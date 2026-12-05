/**
 * A document's Markdown read as blocks, for the Word and PDF downloads
 * (docExport.js). Only what a letter or an application uses is read:
 * headings, paragraphs (their line breaks kept), bulleted and numbered lists
 * (three levels), quotes, code, a horizontal rule, and inside a line bold,
 * italic, code and links. Anything else stays as the text it is.
 *
 * Every block is plain data, so the two builders share one reading and the
 * tests can check it without either library. Each line is read once, left to
 * right, with bounded looks ahead (plainTextInline.js does the same), so a
 * long or odd text cannot make the reading slow.
 *
 * Block shapes:
 *   { type: 'heading', level: 1..6, runs }
 *   { type: 'paragraph', lines: [runs, ...] }
 *   { type: 'list', items: [{ ordered, level: 0..2, runs }, ...] }
 *   { type: 'quote', lines: [runs, ...] }
 *   { type: 'code', lines: [string, ...] }
 *   { type: 'rule' }
 * A run: { text, bold?, italic?, code?, link? } (link is an http, https or
 * mailto address; any other address is dropped and its text kept).
 */

const ESCAPABLE = '\\`*_{}[]()#+-.!~>|<';
/** How far a link, a code span or an address is looked for: the same bound as plainTextInline.js. */
const SCAN = 600;
const MAX_LIST_LEVEL = 2;

const HEADING = /^ {0,3}(#{1,6})(?:\s+(.*?))?\s*#*\s*$/;
const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const RULE = /^ {0,3}([-*_])(?:\s*\1){2,}\s*$/;
const QUOTE = /^ {0,3}> ?(.*)$/;
const BULLET = /^(\s*)[-*+]\s+(.*)$/;
const NUMBERED = /^(\s*)\d{1,9}[.)]\s+(.*)$/;

/** Is this an address a downloaded file may link to? */
export function isExportableLink(url) {
  return /^(https?:\/\/[^\s]+|mailto:[^\s]+)$/i.test(String(url ?? ''));
}

const isSpace = (char) => char === undefined || /\s/.test(char);
const isWordChar = (char) => char !== undefined && /[\p{L}\p{N}]/u.test(char);

/** Where `char` next appears from `from`, looking no further than SCAN characters, or -1. */
function indexWithin(line, char, from) {
  const end = Math.min(line.length, from + SCAN);
  for (let i = from; i < end; i += 1) if (line[i] === char) return i;
  return -1;
}

/** `[text](address)` with its `[` at `start`, as { text, url, end }, or null. */
function readLink(line, start) {
  const closeText = indexWithin(line, ']', start + 1);
  if (closeText < 0 || line[closeText + 1] !== '(') return null;
  const closeUrl = indexWithin(line, ')', closeText + 2);
  if (closeUrl < 0) return null;
  const [url] = line
    .slice(closeText + 2, closeUrl)
    .trim()
    .split(/\s/, 1);
  return { text: line.slice(start + 1, closeText), url, end: closeUrl + 1 };
}

/** For each index, how many unescaped `*` and `_` come at or after it: an opener needs a closer later. */
function markerCounts(line) {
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

/** Do two runs carry the same style, so the second can join the first? */
const sameStyle = (a, b) =>
  !a.code && !b.code && a.bold === b.bold && a.italic === b.italic && a.link === b.link;

/**
 * Reads one line into runs. Each rule below looks at the character under
 * `i`; a rule that applies writes what it read, moves `i` on and answers
 * true. Any other character is plain text.
 */
class InlineReader {
  constructor(text, base) {
    this.text = text;
    this.base = base;
    this.style = { bold: Boolean(base.bold), italic: Boolean(base.italic) };
    this.remaining = markerCounts(text);
    this.runs = [];
    this.buffer = '';
    this.i = 0;
  }

  push(value, extra = {}) {
    if (!value) return;
    const run = { text: value };
    if (this.style.bold) run.bold = true;
    if (this.style.italic) run.italic = true;
    Object.assign(run, extra);
    const last = this.runs.at(-1);
    if (last && sameStyle(last, run)) last.text += run.text;
    else this.runs.push(run);
  }

  flush() {
    this.push(this.buffer);
    this.buffer = '';
  }

  /** `\\*` is a plain `*`. */
  escaped() {
    const { text, i } = this;
    if (text[i] !== '\\' || i + 1 >= text.length || !ESCAPABLE.includes(text[i + 1])) return false;
    this.buffer += text[i + 1];
    this.i += 2;
    return true;
  }

  /** A code span between backticks. */
  code() {
    const { text, i } = this;
    if (text[i] !== '`') return false;
    const close = indexWithin(text, '`', i + 1);
    if (close <= i + 1) return false;
    this.flush();
    this.push(text.slice(i + 1, close), { code: true });
    this.i = close + 1;
    return true;
  }

  /** `![description](address)`: a picture cannot travel in the text, so its description stays. */
  image() {
    const { text, i } = this;
    if (text[i] !== '!' || text[i + 1] !== '[') return false;
    const image = readLink(text, i + 1);
    if (!image) return false;
    this.buffer += image.text;
    this.i = image.end;
    return true;
  }

  /** `[text](address)`, its text read for emphasis; the link kept only when it may be. */
  link() {
    const { text, i } = this;
    if (text[i] !== '[' || this.base.inLink) return false;
    const link = readLink(text, i);
    if (!link) return false;
    this.flush();
    const url = isExportableLink(link.url) ? link.url : null;
    for (const { text: value, ...extra } of parseInline(link.text, {
      ...this.style,
      inLink: true,
    })) {
      this.push(value, url ? { ...extra, link: url } : extra);
    }
    this.i = link.end;
    return true;
  }

  /** An address in angle brackets. */
  address() {
    const { text, i } = this;
    if (text[i] !== '<' || this.base.inLink) return false;
    const close = indexWithin(text, '>', i + 1);
    const address = close > 0 ? text.slice(i + 1, close) : '';
    if (!isExportableLink(address)) return false;
    this.flush();
    this.push(address.replace(/^mailto:/i, ''), { link: address });
    this.i = close + 1;
    return true;
  }

  /** `**` or `__` turns bold on or off, `*` or `_` italic, when it is a marker and not a symbol. */
  emphasis() {
    const { text, i } = this;
    const char = text[i];
    if (char !== '*' && char !== '_') return false;
    const length = text[i + 1] === char ? 2 : 1;
    const key = length === 2 ? 'bold' : 'italic';
    const before = text[i - 1];
    const after = text[i + length];
    if (char === '_' && isWordChar(before) && isWordChar(after)) return false;
    const closes = this.style[key] && !isSpace(before);
    const opens = !this.style[key] && !isSpace(after) && this.remaining(char, i + length) >= length;
    if (!closes && !opens) return false;
    this.flush();
    this.style[key] = !this.style[key];
    this.i += length;
    return true;
  }

  read() {
    while (this.i < this.text.length) {
      const applied =
        this.escaped() ||
        this.code() ||
        this.image() ||
        this.link() ||
        this.address() ||
        this.emphasis();
      if (!applied) {
        this.buffer += this.text[this.i];
        this.i += 1;
      }
    }
    this.flush();
    return this.runs;
  }
}

/**
 * One line of Markdown as runs. `base` is the style the runs start with; a
 * link's own text is read with `inLink`, so it holds no further links.
 */
export function parseInline(line, base = {}) {
  return new InlineReader(String(line ?? ''), base).read();
}

/** The list item a line starts, or null. Two spaces (or a tab) of indent is one level. */
function listItem(line) {
  const numbered = NUMBERED.exec(line);
  const match = numbered ?? BULLET.exec(line);
  if (!match) return null;
  const indent = match[1].replace(/\t/g, '  ').length;
  return {
    ordered: Boolean(numbered),
    level: Math.min(MAX_LIST_LEVEL, Math.floor(indent / 2)),
    runs: parseInline(match[2]),
  };
}

/** A line under a list item added to it in place: a fresh copy per line was quadratic in a long item. */
function carryOn(item, line) {
  item.runs.push({ text: ' ' });
  for (const run of parseInline(line.trim())) item.runs.push(run);
}

/**
 * The whole text as blocks.
 * @param {string} markdown
 * @returns {object[]}
 */
export function parseBlocks(markdown) {
  const lines = String(markdown ?? '')
    .replace(/\r\n?/g, '\n')
    .split('\n');
  const blocks = [];
  let open = null; // the paragraph, list or quote still being added to

  const close = () => {
    open = null;
  };
  const start = (block) => {
    blocks.push(block);
    open = block;
  };

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const fence = FENCE.exec(line);
    if (fence) {
      close();
      // It closes on a line of at least as many of the same mark as opened it.
      const [, closing] = fence;
      const code = [];
      index += 1;
      while (index < lines.length && !lines[index].trimStart().startsWith(closing)) {
        code.push(lines[index]);
        index += 1;
      }
      blocks.push({ type: 'code', lines: code });
      continue;
    }
    if (!line.trim()) {
      close();
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      close();
      blocks.push({
        type: 'heading',
        level: heading[1].length,
        runs: parseInline(heading[2] ?? ''),
      });
      continue;
    }
    if (RULE.test(line)) {
      close();
      blocks.push({ type: 'rule' });
      continue;
    }
    const quote = QUOTE.exec(line);
    if (quote) {
      if (open?.type !== 'quote') start({ type: 'quote', lines: [] });
      open.lines.push(parseInline(quote[1]));
      continue;
    }
    const item = listItem(line);
    if (item) {
      if (open?.type !== 'list') start({ type: 'list', items: [] });
      open.items.push(item);
      continue;
    }
    if (open?.type === 'list') {
      // A line under an item, not a new item: it carries on that item.
      carryOn(open.items.at(-1), line);
      continue;
    }
    if (open?.type !== 'paragraph') start({ type: 'paragraph', lines: [] });
    open.lines.push(parseInline(line.trim()));
  }
  return blocks;
}

/** The text of some runs, without any style. */
export const runsText = (runs) => runs.map((run) => run.text).join('');
