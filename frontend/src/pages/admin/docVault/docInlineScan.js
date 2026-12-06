/**
 * The small readers docInline.js uses to read one line of Markdown: where a
 * character next appears (within a bound), a link's parts, and how many
 * emphasis markers are left. Each looks a bounded distance ahead, so a long
 * or odd line cannot make the reading slow.
 */

export const ESCAPABLE = '\\`*_{}[]()#+-.!~>|<';
/** How far a link, a code span or an address is looked for: the same bound as plainTextInline.js. */
const SCAN = 600;

/** Is this an address a downloaded file may link to? */
export function isExportableLink(url) {
  return /^(https?:\/\/[^\s]+|mailto:[^\s]+)$/i.test(String(url ?? ''));
}

export const isSpace = (char) => char === undefined || /\s/.test(char);
export const isWordChar = (char) => char !== undefined && /[\p{L}\p{N}]/u.test(char);

/** Where `char` next appears from `from`, looking no further than SCAN characters, or -1. */
export function indexWithin(line, char, from) {
  const end = Math.min(line.length, from + SCAN);
  for (let i = from; i < end; i += 1) if (line[i] === char) return i;
  return -1;
}

/** How many times `char` repeats from `from`. */
export function runLength(line, char, from) {
  let end = from;
  while (line[end] === char) end += 1;
  return end - from;
}

/**
 * Where a run of exactly `length` backticks starts after `from`, looking no
 * further than SCAN characters, or -1: a code span opened by two backticks
 * closes only on two, and a single backtick inside it is text.
 */
export function closingTicks(line, from, length) {
  const end = Math.min(line.length, from + SCAN);
  let i = from;
  while (i < end) {
    if (line[i] !== '`') {
      i += 1;
      continue;
    }
    const run = runLength(line, '`', i);
    if (run === length) return i;
    i += run;
  }
  return -1;
}

/**
 * The `)` that ends a link's address opened at `from`, looking no further
 * than SCAN characters, or -1. Parentheses inside the address pair up and a
 * `\)` is text, so `https://example.com/a_(b)` keeps its last `)`.
 */
function closingParen(line, from) {
  const end = Math.min(line.length, from + SCAN);
  let depth = 0;
  for (let i = from; i < end; i += 1) {
    const char = line[i];
    if (char === '\\') i += 1;
    else if (char === '(') depth += 1;
    else if (char === ')' && depth === 0) return i;
    else if (char === ')') depth -= 1;
  }
  return -1;
}

/** `[text](address)` with its `[` at `start`, as { text, url, end }, or null. */
export function readLink(line, start) {
  const closeText = indexWithin(line, ']', start + 1);
  if (closeText < 0 || line[closeText + 1] !== '(') return null;
  const closeUrl = closingParen(line, closeText + 2);
  if (closeUrl < 0) return null;
  const [url] = line
    .slice(closeText + 2, closeUrl)
    .trim()
    .split(/\s/, 1);
  return { text: line.slice(start + 1, closeText), url, end: closeUrl + 1 };
}

/** For each index, how many unescaped `*` and `_` come at or after it: an opener needs a closer later. */
export function markerCounts(line) {
  const escaped = new Array(line.length).fill(false);
  for (let i = 1; i < line.length; i += 1) escaped[i] = line[i - 1] === '\\' && !escaped[i - 1];
  const stars = new Array(line.length + 1).fill(0);
  const unders = new Array(line.length + 1).fill(0);
  for (let i = line.length - 1; i >= 0; i -= 1) {
    stars[i] = stars[i + 1] + (line[i] === '*' && !escaped[i] ? 1 : 0);
    unders[i] = unders[i + 1] + (line[i] === '_' && !escaped[i] ? 1 : 0);
  }
  return (char, from) => (char === '*' ? stars[from] : unders[from]);
}
