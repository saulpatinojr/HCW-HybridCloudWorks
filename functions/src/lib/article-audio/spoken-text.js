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

export const CODE_NOTE = 'There is a code example here. You can find it in the written article.';
export const TABLE_NOTE = 'There is a table here. You can find it in the written article.';

const text = (value) => String(value ?? '').trim();
const list = (value) => (Array.isArray(value) ? value : []);
/** A sentence end, unless the words already have one. */
const sentence = (value) => {
  const words = text(value);
  return !words || /[.!?:;…]["”')\]]*$/.test(words) ? words : `${words}.`;
};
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

/** Markdown marks and brackets off one line that is already free of blocks. The lengths keep a line of open brackets from being slow. */
function plainLine(line) {
  return line
    .replace(/!\[[^[\]]{0,500}\]\([^)]{0,2000}\)/g, '')
    .replace(/\[\^[^[\]]{1,100}\]:?/g, '')
    // The address may hold one pair of brackets of its own: `/wiki/Foo_(bar)`.
    .replace(/\[([^[\]]{0,500})\]\([^()]{0,2000}(?:\([^()]{0,500}\)[^()]{0,500})?\)/g, '$1')
    .replace(/\[([^[\]]{1,500})\]\[[^[\]]{0,200}\]/g, '$1')
    .replace(/<?\b(?:https?:\/\/|www\.)[^\s<>)]+>?/gi, '')
    .replace(/`+([^`]*)`+/g, '$1')
    .replace(/(\*\*\*|\*\*|~~)(?=\S)(.+?)\1/g, '$2')
    .replace(/(^|[\s(“"'])__(?=\S)(.+?)__(?=[\s.,;:!?)”"']|$)/g, '$1$2')
    .replace(/(^|[\s(“"'])[*_](?=\S)([^*_]+?)[*_](?=[\s.,;:!?)”"']|$)/g, '$1$2')
    .replace(/\\([\\`*_{}[\]()#+.!|~>-])/g, '$1')
    .replace(/[[\]{}]/g, ' ')
    .replace(/\p{Extended_Pictographic}\uFE0F?/gu, (mark) => (/[\d#*©®™]/u.test(mark) ? mark : ''))
    .replace(/\(\s*\)/g, '')
    .replace(/\s+/g, ' ')
    .replace(/ ([.,;:!?])/g, '$1')
    .trim();
}

const RULE_LINE = /^\s*([-*_=]\s*){3,}$/;
/** A link's address or a footnote's text, kept at the foot of the page. */
const SET_ASIDE = /^\s*\[[^\]]+\]:\s*\S/;
/** Read on a line whose runs of spaces are already one space, so neither pattern can be slow. */
const HEADING = /^ ?#{1,6} (\S.*)$/;
/** The closing marks of `## Title ##`; the # of "C#" has no space before it. */
const HEADING_END = / #+ ?$/;
/** `[!NOTE]` at the start of a call-out. */
const CALLOUT_MARK = /^ ?\[!\w{1,20}\] ?/;
const LIST_ITEM = /^\s*(?:[-*+]|(\d+)[.)])\s+(?:\[[ xX]\]\s+)?(.*)$/;

/** The body's lines as paragraphs, each ending as a sentence; a heading and each list item stand alone. */
function paragraphsOf(body) {
  const paragraphs = [];
  let open = [];
  const close = () => {
    const words = sentence(plainLine(open.join(' ')));
    if (/[\p{L}\p{N}]/u.test(words)) paragraphs.push(words);
    open = [];
  };
  for (const raw of body.split(/\r?\n/)) {
    // One space for many, the quote and call-out marks off, and no backslash that only breaks the line.
    const line = raw.replace(/\s+/g, ' ').replace(/^ ?(> ?)+/, '').replace(CALLOUT_MARK, '').replace(/\\ ?$/, '');
    const heading = HEADING.exec(line);
    const item = LIST_ITEM.exec(line);
    if (!line.trim() || RULE_LINE.test(line) || SET_ASIDE.test(line)) {
      close();
    } else if (heading || item) {
      close();
      open.push(heading ? heading[1].replace(HEADING_END, '') : `${item[1] ? `${item[1]}. ` : ''}${item[2]}`);
      if (heading) close();
    } else {
      open.push(line.trim());
    }
  }
  close();
  return paragraphs;
}

const FENCE = /^\s*(?:>\s?)*(`{3,}|~{3,})(.*)$/;

/** Every fenced code block replaced by what `code()` says; one never closed runs to the end. */
function withoutFences(body, code) {
  const kept = [];
  let fence = null;
  for (const line of body.split(/\r?\n/)) {
    const mark = FENCE.exec(line);
    if (fence) {
      // It ends at the same mark, at least as long, with nothing after it.
      if (mark && mark[1][0] === fence[0] && mark[1].length >= fence.length && !mark[2].trim()) fence = null;
    } else if (mark) {
      fence = mark[1];
      kept.push(code());
    } else kept.push(line);
  }
  return kept.join('\n');
}

/** Tags that say a body is HTML, where an indented line is only an indented line. */
const HTML_BLOCK = /<(p|div|h[1-6]|ul|ol|table|section|article)\b/i;
const INDENTED = /^(?: {4}|\t)\s*\S/;

/** Code marked by four spaces: after an empty line, and not the rest of a list item. */
function withoutIndentedCode(body, code) {
  if (HTML_BLOCK.test(body)) return body;
  const kept = [];
  let inCode = false;
  let inList = false;
  let afterGap = true;
  for (const line of body.split('\n')) {
    const empty = !line.trim();
    const indented = INDENTED.test(line);
    if (!empty && !indented) {
      inCode = false;
      inList = /^\s*(?:[-*+]|\d+[.)])\s/.test(line);
    }
    if (indented && !inCode && afterGap && !inList) {
      inCode = true;
      kept.push(code());
    } else if (!inCode) kept.push(line);
    afterGap = empty;
  }
  return kept.join('\n');
}

/** Inline code with its angle brackets as entities, so `List<string>` is not taken for a tag. */
const guardInlineCode = (body) =>
  body.replace(/`([^`\n]{1,300})`/g, (_all, inner) => `\`${inner.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}\``);

const TABLE_RULE = /^[\s|:-]+$/;
const isTableRule = (line) => TABLE_RULE.test(line) && line.includes('|') && line.includes('--');

/** Every Markdown table (a header line, a line of dashes, then rows) replaced by what `table()` says. */
function withoutTables(body, table) {
  const lines = body.split('\n');
  const kept = [];
  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i].includes('|') && isTableRule(lines[i + 1] ?? '')) {
      kept.push(table());
      i += 1;
      while ((lines[i + 1] ?? '').includes('|')) i += 1;
    } else kept.push(lines[i]);
  }
  return kept.join('\n');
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
