/**
 * spoken-text.js — an article turned into the words a single voice reads
 * aloud for "Listen to this article" (ADR 0056). Pure.
 *
 * The podcast and Learning have a model write a script from an article
 * (listen-and-learn/article-script.js). Here nothing is rewritten: the
 * listener hears the article's own sentences, so what cannot be spoken has to
 * be taken out by rule.
 *
 *   code, tables and comparison blocks   one short note where they stood, so
 *                                        the sentence that points at them
 *                                        still makes sense
 *   notes, tips, call-outs, quotes,      read as sentences
 *   figures and timelines
 *   pictures, videos, link lists,        left out, with nothing said
 *   drawings and spacing
 *   web addresses                        left out; a link keeps its words
 *
 * SQUARE BRACKETS never reach the voice: the speech model reads `[laughs]` as
 * an instruction. What was inside them stays as plain words.
 *
 * Order matters in the same way as in article-script.js: blocks (modules, then
 * code) come out before anything that would read their contents as prose.
 */
import { createHash } from 'node:crypto';
import { MODULE_TAG_REGEX } from '../cms/content-modules.js';
import { resolveArticleTitle } from '../listen-and-learn/article-script.js';
import { paragraphsOf, plainLine, sentence } from './spoken-lines.js';
import { guardInlineCode, withoutFences, withoutIndentedCode, withoutTables } from './written-blocks.js';

export const CODE_NOTE = 'There is a code example here. You can find it in the written article.';
export const TABLE_NOTE = 'There is a table here. You can find it in the written article.';

const text = (value) => String(value ?? '').trim();
const list = (value) => (Array.isArray(value) ? value : []);
const joined = (...parts) => parts.map(sentence).filter(Boolean).join(' ');

/** What each JSON module says aloud; a type that is not here says nothing. */
const SPOKEN_MODULES = {
  callout: (m) => joined(m.title, m.body),
  pull_quote: (m) => (text(m.attribution) ? `${sentence(m.text)} ${sentence(`That is from ${text(m.attribution)}`)}` : sentence(m.text)),
  stat_board: (m) => list(m.stats).map((s) => sentence(`${text(s?.label)}: ${text(s?.value)}`)).join(' '),
  timeline: (m) => list(m.steps).map((s) => joined(s?.title, s?.body)).join('\n\n'),
  comparison: () => TABLE_NOTE,
};
/** Modules whose body is Markdown to read. */
const PROSE_MODULES = new Set(['fact', 'recommendation', 'text']);

/** One module tag as the words it becomes; `counts` learns what was left for the written page. */
function spokenModule(type, body, counts) {
  if (PROSE_MODULES.has(type)) return body;
  if (type === 'code') {
    counts.codeBlocks += 1;
    return CODE_NOTE;
  }
  if (type === 'comparison') counts.tables += 1;
  if (!Object.hasOwn(SPOKEN_MODULES, type)) return '';
  try {
    const parsed = JSON.parse(body.trim());
    return parsed && typeof parsed === 'object' ? SPOKEN_MODULES[type](parsed) : '';
  } catch {
    return '';
  }
}

const NAMED_ENTITIES = new Map([
  ['nbsp', ' '], ['lt', '<'], ['gt', '>'], ['quot', '"'], ['apos', "'"], ['mdash', '—'], ['ndash', '–'],
  ['hellip', '…'], ['rsquo', '’'], ['lsquo', '‘'], ['rdquo', '”'], ['ldquo', '“'], ['copy', ''], ['reg', ''], ['trade', ''],
]);

/** HTML entities as characters, `&amp;` last so `&amp;lt;` is not read twice. */
function decodeEntities(value) {
  return value
    .replace(/&#(x?)([0-9a-f]{1,6});/gi, (_all, hex, digits) => {
      const code = Number.parseInt(digits, hex ? 16 : 10);
      return code >= 32 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : ' ';
    })
    .replace(/&([a-z]+);/gi, (all, name) => NAMED_ENTITIES.get(name.toLowerCase()) ?? all)
    .replace(/&amp;/gi, '&');
}

/** Tags off, to a fixed point: a tag split by another survives a single pass. */
function stripTags(value) {
  let before;
  let out = value;
  do {
    before = out;
    out = out.replace(/<!--[\s\S]*?-->/g, ' ').replace(/<\/?[a-z][^<>]*>/gi, ' ');
  } while (out !== before);
  return out;
}

const firstText = (doc, fields) => fields.map((field) => doc[field]).find((value) => typeof value === 'string' && value.trim());

/**
 * The body the public page shows, in the page's own order: a framework's page
 * prefers its overview (FrameworkDetailTemplate), every other one the edited
 * draft (blogPostModel.js normalizeArticle; a test holds the two together).
 * NOT getPrimaryContentBody, whose first choice is `postContent`: that is
 * what an article started as, and an edit does not change it.
 */
export function articleBodyFor(doc = {}) {
  if (isFramework(doc)) {
    const overview = firstText(doc, ['overviewHtml', 'postContent', 'blogDraft']);
    if (overview) return overview;
  }
  return firstText(doc, ['blogDraft', 'Content', 'content', 'postContent']) ?? '';
}

const kindOf = (doc) => text(doc?.type || doc?.publishTarget || doc?.contentType).toLowerCase();
const isFramework = (doc) => kindOf(doc) === 'framework';

/** Kinds that get no reading: an interview speaks a guest's words, an architecture page is many small fields. */
export const KINDS_NOT_READ = Object.freeze(['interview', 'architecture']);
export const isReadableKind = (doc) =>
  ![doc?.type, doc?.publishTarget, doc?.contentType].some((kind) => KINDS_NOT_READ.includes(text(kind).toLowerCase()));

/** Far past any article here (they run to about 20,000); it bounds the work, not the reading. */
const MAX_BODY_CHARACTERS = 200_000;

/**
 * @param {object} doc the content document
 * @returns {{ text: string, characters: number, textHash: string,
 *   leftOut: { codeBlocks: number, tables: number } }}
 *   `text` is '' when the article has no words to read
 */
export function spokenText(doc) {
  const counts = { codeBlocks: 0, tables: 0 };
  const code = () => {
    counts.codeBlocks += 1;
    return `\n\n${CODE_NOTE}\n\n`;
  };
  const table = () => {
    counts.tables += 1;
    return `\n\n${TABLE_NOTE}\n\n`;
  };

  let body = articleBodyFor(doc).slice(0, MAX_BODY_CHARACTERS);
  // Code fences first: an article about these very blocks may show one inside a fence.
  body = withoutFences(body, code);
  body = body.replace(new RegExp(MODULE_TAG_REGEX.source, 'g'), (_all, type, _align, inner) => `\n\n${spokenModule(type, inner, counts)}\n\n`);
  body = guardInlineCode(withoutIndentedCode(withoutTables(body, table), code))
    .replace(/<(script|style|svg|noscript|iframe|video|audio|figure)\b[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<pre\b[\s\S]*?<\/pre\s*>/gi, code)
    .replace(/<table\b[\s\S]*?<\/table\s*>/gi, table)
    // Headings and blocks in HTML become lines of their own before their tags go.
    .replace(/<h[1-6]\b[^>]*>([\s\S]*?)<\/h[1-6]\s*>/gi, '\n\n# $1\n\n')
    .replace(/<li\b[^>]*>/gi, '\n- ')
    .replace(/<\/?(p|div|section|article|ul|ol|blockquote|br|hr)\b[^>]*>/gi, '\n\n');
  body = decodeEntities(stripTags(body));

  const paragraphs = paragraphsOf(body);
  // Two examples in a row need one note, not two.
  const spoken = paragraphs.filter((words, i) => !(words === paragraphs[i - 1] && (words === CODE_NOTE || words === TABLE_NOTE)));
  if (spoken.length === 0) return { text: '', characters: 0, textHash: '', leftOut: counts };

  const title = sentence(plainLine(decodeEntities(stripTags(resolveArticleTitle(doc)))));
  const sameWords = (a, b) => a.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '') === b.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  if (title && !sameWords(spoken[0], title)) spoken.unshift(title);
  const words = spoken.join('\n\n');
  return {
    text: words,
    characters: [...words].length,
    textHash: createHash('sha256').update(words).digest('hex').slice(0, 16),
    leftOut: counts,
  };
}
