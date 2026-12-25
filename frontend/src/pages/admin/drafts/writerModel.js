/**
 * What the AI writer's card, dialogs and reference list on Drafts work from:
 * pure, so the words and the rules are tested without drawing anything. The
 * server's half is functions/src/lib/content/draft-writer/model.js (ADR 0053).
 */
import { moduleDataToString, parseModulesFromMarkdown, MAX_MODULES } from '@/lib/moduleParser';

export const WRITE_DRAFT_JOB_TYPE = 'write-draft';

/** The server's four questions, in its order. */
export const STORY_QUESTIONS = Object.freeze([
  ['happened', 'What happened when you tried it?'],
  ['surprised', 'What surprised you?'],
  ['opinion', 'What is your opinion?'],
  ['advice', 'What would you tell a student?'],
]);
export const MAX_ANSWER_CHARS = 2000;
export const MAX_NOTES = 5;
export const MAX_LINKS = 10;
export const MAX_URL_CHARS = 2000;

/** The address when it is a web link, or null. */
export function webLink(value) {
  try {
    const url = new URL(String(value || '').trim());
    const plain = ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password;
    return plain && url.href.length <= MAX_URL_CHARS ? url.href : null;
  } catch {
    return null;
  }
}

const siteOf = (link) => new URL(link).hostname.replace(/^www\./, '');

/** A draft needs a title before it can be saved; the writer's own takes its place. */
export const placeholderTitle = (link) => `Article from ${siteOf(link)}`;

/** Only the answers with something in them. */
export const filledAnswers = (answers = {}) =>
  Object.fromEntries(
    STORY_QUESTIONS.map(([key]) => [key, String(answers[key] || '').trim()]).filter(
      ([, answer]) => answer
    )
  );

/**
 * What the owner has typed for the writer. `madeUpTitle` is the title this page
 * gave a draft so it could be saved; while the draft still has it, the writer's
 * own may take its place.
 */
export const storyFrom = (record) => ({
  url: record?.url || '',
  answers: record?.answers || {},
  noteIds: record?.noteIds || [],
  madeUpTitle: webLink(record?.url) ? placeholderTitle(record.url) : null,
});
export const hasStory = ({ url, answers, noteIds }) =>
  Boolean(url.trim() || noteIds.length || Object.keys(filledAnswers(answers)).length);

/** The pasted links, one a line, and the first line that is not one. */
export function pastedLinks(text) {
  const lines = String(text || '')
    .split(/\s+/)
    .filter(Boolean);
  const bad = lines.find((line) => !webLink(line));
  const links = [...new Set(lines.map(webLink).filter(Boolean))];
  if (bad) return { links, problem: `"${bad.slice(0, 80)}" is not a web link.` };
  const problem = links.length > MAX_LINKS ? `Paste at most ${MAX_LINKS} links at a time.` : '';
  return { links, problem };
}

export const ORIGIN_WORDS = Object.freeze({
  pasted: 'You pasted this',
  source: 'The page this started from',
  'in-source': 'Linked from that page',
  'deep-review': 'Read by the Deep review',
  search: 'Found by a search',
});

/** Two spellings of one page read the same. The path keeps its capitals: `/A` and `/a` can differ. */
function comparable(value) {
  try {
    const url = new URL(value);
    return `${url.protocol}//${url.host}${url.pathname.replace(/\/+$/, '')}${url.search}`;
  } catch {
    return '';
  }
}

/**
 * Where an address in running text may end: a bracket can close the link or be
 * part of the address, and a mark at the end is the sentence's.
 */
function readings(raw) {
  const ends = [...raw.matchAll(/[)\]]/g)].map((match) => match.index);
  return [raw, ...ends.map((end) => raw.slice(0, end))].flatMap((text) => [
    text,
    text.replace(/[.,;:!?*_'`)\]]+$/, ''),
  ]);
}

/** Every web address already in the article, for "already in the article". */
export function linksIn(body) {
  // Cut at each new address, and again whole: one address can hold another.
  const parts = String(body || '')
    .split(/[\s"<>]+/)
    .flatMap((word) => {
      const start = word.search(/https?:\/\//);
      return start < 0 ? [] : [word.slice(start), ...word.split(/(?=https?:\/\/)/)];
    });
  const found = parts.filter((part) => /^https?:\/\//.test(part));
  return new Set(found.flatMap(readings).map(comparable));
}
export const isIn = (links, url) => links.has(comparable(url));

/** What the page is called in the article: its title, or its site when it has none. */
const nameOf = ({ title, url }) =>
  String(title || '')
    .replace(/[<>]/g, '')
    .trim() || siteOf(url);

const HEADING = '## Further reading';
const HEADING_LINE = /^## Further reading[ \t]*$/m;
const SECTION = /^## Further reading\n+(<module type="links"[^>]*>)([\s\S]*?)<\/module>/m;

function linksOf(json) {
  try {
    const { links } = JSON.parse(json);
    return Array.isArray(links) ? links : null;
  } catch {
    return null;
  }
}

/**
 * The article with the ticked pages under "Further reading": added to that
 * section's list when the article has one, else in a new section at the end.
 *
 * @returns {{ body: string } | { problem: string }}
 */
export function addFurtherReading(body, references) {
  const text = String(body || '').replace(/\r\n?/g, '\n');
  const added = references.map((ref) => ({ title: nameOf(ref), url: new URL(ref.url).href }));
  const section = SECTION.exec(text);
  const before = section && linksOf(section[2]);
  if (before) {
    const block = `${section[1]}${JSON.stringify({ links: [...before, ...added] })}</module>`;
    const at = section.index;
    return {
      body: `${text.slice(0, at)}${HEADING}\n\n${block}${text.slice(at + section[0].length)}`,
    };
  }
  if (parseModulesFromMarkdown(text).modules.length >= MAX_MODULES) {
    return {
      problem: `An article holds at most ${MAX_MODULES} blocks. Delete one, then add these.`,
    };
  }
  const block = moduleDataToString({ type: 'links', align: 'all', links: added });
  const heading = HEADING_LINE.exec(text);
  if (heading) {
    const at = heading.index + heading[0].length;
    return { body: `${text.slice(0, at)}\n\n${block}${text.slice(at)}` };
  }
  const start = text.trimEnd();
  return { body: `${start ? `${start}\n\n` : ''}${HEADING}\n\n${block}\n` };
}

/** The words under the button while the job runs. */
export const WORKING_WORDS = Object.freeze({
  write: 'Reading the page and writing. This takes one to four minutes.',
  improve: 'Writing a better version. This takes one to four minutes.',
  references: 'Finding pages and opening each one. This takes about a minute.',
});
