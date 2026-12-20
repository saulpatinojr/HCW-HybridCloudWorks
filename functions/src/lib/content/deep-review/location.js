/**
 * location.js — where a quoted passage sits in a draft, in words a person can
 * find on the page: "Section “Alerts”, paragraph 2" (Deep review, ADR 0051).
 *
 * A model is asked to quote the passage it means rather than to count
 * paragraphs, because models count badly and quote well. This module finds
 * the quote in the body and names the section and the block. A quote that is
 * not in the body is reported as not found, never guessed: the finding then
 * says so, and the owner knows the reviewer may have misread the draft.
 */

const HEADING = /^(#{1,6})\s+(.+?)\s*#*\s*$/;
const FENCE = /^\s*(```|~~~)/;

/**
 * The body as blocks: each paragraph, list, table, code block or module with
 * its section heading, its kind, its number within the section, and the
 * character range it covers.
 *
 * @param {string} body
 * @returns {Array<{ start: number, end: number, heading: string|null, kind: string, index: number }>}
 */
export function blocksOf(body = '') {
  const text = String(body || '');
  const state = { blocks: [], counters: new Map(), heading: null, current: null, inFence: false };
  let offset = 0;
  for (const line of text.split('\n')) {
    readLine(state, line, offset, offset + line.length);
    offset += line.length + 1;
  }
  closeBlock(state, text.length);
  return state.blocks;
}

const BLOCK_KINDS = [
  [/^<module\b/i, 'module'],
  [/^([-*+]|\d+[.)])\s/, 'list'],
  [/^\|/, 'table'],
];

/** What kind of block a line starts. */
function blockKind(line) {
  const trimmed = line.trim();
  return BLOCK_KINDS.find(([pattern]) => pattern.test(trimmed))?.[1] || 'paragraph';
}

function closeBlock(state, end) {
  if (!state.current) return;
  state.current.end = end;
  state.blocks.push(state.current);
  state.current = null;
}

function openBlock(state, start, kind) {
  const key = `${state.heading ?? ''}\u0000${kind}`;
  const index = (state.counters.get(key) || 0) + 1;
  state.counters.set(key, index);
  state.current = { start, end: start, heading: state.heading, kind, index };
}

/** A line inside or opening a code fence. Returns true when the line was the fence's. */
function readFenceLine(state, line, start, end) {
  if (state.inFence) {
    if (FENCE.test(line)) {
      state.inFence = false;
      closeBlock(state, end);
    }
    return true;
  }
  if (!FENCE.test(line)) return false;
  closeBlock(state, start);
  state.inFence = true;
  openBlock(state, start, 'code block');
  return true;
}

/** A heading line. Returns true when the line was one. */
function readHeadingLine(state, line, start, end) {
  const match = line.match(HEADING);
  if (!match) return false;
  closeBlock(state, start);
  state.heading = match[2].trim();
  state.blocks.push({ start, end, heading: state.heading, kind: 'heading', index: 1 });
  return true;
}

function readLine(state, line, start, end) {
  if (readFenceLine(state, line, start, end) || readHeadingLine(state, line, start, end)) return;
  if (!line.trim()) closeBlock(state, start);
  else if (!state.current) openBlock(state, start, blockKind(line));
}

/** Whitespace collapsed and lower-cased, with a map from each kept character back to the original. */
function normalized(text) {
  let out = '';
  const map = [];
  let lastSpace = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (/\s/.test(ch)) {
      if (!lastSpace && out.length) {
        out += ' ';
        map.push(i);
      }
      lastSpace = true;
      continue;
    }
    lastSpace = false;
    out += ch.toLowerCase();
    map.push(i);
  }
  return { out: out.trimEnd(), map };
}

/** Typographic quotes and backticks read as their plain forms, so a quote with ’ still matches '. */
const plain = (text) =>
  String(text || '')
    .replace(/[\u2018\u2019\u201B]/g, "'")
    .replace(/[\u201C\u201D\u201F]/g, '"')
    .replace(/`/g, '');

/**
 * Where `quote` starts in `body`, as a character offset, or -1.
 *
 * @param {string} body
 * @param {string} quote
 * @returns {number}
 */
export function findQuote(body, quote) {
  const needle = String(quote || '').trim();
  if (needle.length < 4) return -1;
  const exact = String(body || '').indexOf(needle);
  if (exact >= 0) return exact;
  const hay = normalized(plain(body));
  const want = normalized(plain(needle)).out;
  if (!want) return -1;
  const at = hay.out.indexOf(want);
  return at >= 0 ? hay.map[at] : -1;
}

/** The words for one block. */
function describe(block) {
  if (!block) return null;
  const where = block.heading ? `Section “${block.heading}”` : 'Opening';
  if (block.kind === 'heading') return `${where}, heading`;
  return `${where}, ${block.kind} ${block.index}`;
}

/**
 * Where `quote` sits, in words, or null when it is not in the body.
 *
 * @param {string} body
 * @param {string} quote
 * @param {ReturnType<typeof blocksOf>} [blocks] - pass a precomputed list when locating many quotes
 * @returns {string|null}
 */
export function locate(body, quote, blocks = blocksOf(body)) {
  const at = findQuote(body, quote);
  if (at < 0) return null;
  return describe(blocks.find((b) => at >= b.start && at <= b.end) || null) || 'Opening';
}

/** Where a character offset sits, in words (for checks that find their own offsets). */
export function locateOffset(body, offset, blocks = blocksOf(body)) {
  return describe(blocks.find((b) => offset >= b.start && offset <= b.end) || null) || 'Opening';
}
