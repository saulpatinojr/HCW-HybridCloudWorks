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
 * long or odd text cannot make the reading slow. A line's own text is read
 * by docInline.js.
 *
 * Block shapes:
 *   { type: 'heading', level: 1..6, runs }
 *   { type: 'paragraph', lines: [runs, ...] }
 *   { type: 'list', items: [{ ordered, level: 0..2, runs, start? }, ...] }
 *     (`start` only on a numbered item whose own number is not 1)
 *   { type: 'quote', lines: [runs, ...] }
 *   { type: 'code', lines: [string, ...] }
 *   { type: 'rule' }
 * A run: { text, bold?, italic?, code?, link? } (link is an http, https or
 * mailto address; any other address is dropped and its text kept).
 */

import { isExportableLink, parseInline } from './docInline';

export { isExportableLink, parseInline };

const MAX_LIST_LEVEL = 2;

// The heading's text is taken whole and its closing marks are cut in code
// (headingText): a pattern that also matched the trailing spaces and marks
// took cubic time on a long run of spaces that did not end the line.
const HEADING = /^ {0,3}(#{1,6})(?:[ \t]+(.*))?$/;
const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const RULE = /^ {0,3}([-*_])(?:\s*\1){2,}\s*$/;
const QUOTE = /^ {0,3}> ?(.*)$/;
const BULLET = /^(\s*)[-*+]\s+(.*)$/;
const NUMBERED = /^(\s*)(\d{1,9})[.)]\s+(.*)$/;
/** A line that may close a fence: only marks of one kind, then only spaces or tabs. */
const FENCE_CLOSE = /^ {0,3}(`+|~+)[ \t]*$/;

/**
 * Does `line` close the fence `opener` opened? CommonMark: the same mark,
 * at least as many of it, and nothing after it but spaces, so a line such as
 * ```js inside a block is code, not the block's end.
 */
export function closesFence(line, opener) {
  const close = FENCE_CLOSE.exec(line);
  return Boolean(close) && close[1][0] === opener[0] && close[1].length >= opener.length;
}

/**
 * A heading's text without its closing `#` marks and the spaces around them,
 * in one pass. The marks close the heading only when a space or tab comes
 * before them (CommonMark), so `# C#` keeps its `#`.
 */
export function headingText(raw) {
  const text = String(raw ?? '').trimEnd();
  let end = text.length;
  while (end > 0 && text[end - 1] === '#') end -= 1;
  if (end === 0) return '';
  if (end === text.length || !/[ \t]/.test(text[end - 1])) return text;
  return text.slice(0, end).trimEnd();
}

/**
 * The list item a line starts, or null. Two spaces (or a tab) of indent is
 * one level; a numbered item other than 1 keeps its own number as `start`,
 * which listNumbers uses when a count begins at that item.
 */
function listItem(line) {
  const numbered = NUMBERED.exec(line);
  const match = numbered ?? BULLET.exec(line);
  if (!match) return null;
  const indent = match[1].replace(/\t/g, '  ').length;
  const item = {
    ordered: Boolean(numbered),
    level: Math.min(MAX_LIST_LEVEL, Math.floor(indent / 2)),
    runs: parseInline(match.at(-1)),
  };
  const number = numbered ? Number(numbered[2]) : 1;
  if (number !== 1) item.start = number;
  return item;
}

/** A line under a list item added to it in place: a fresh copy per line was quadratic in a long item. */
function carryOn(item, line) {
  item.runs.push({ text: ' ' });
  for (const run of parseInline(line.trim())) item.runs.push(run);
}

/** The rules BlockReader tries on each line, in order; the last one always applies. */
const BLOCK_RULES = ['fence', 'blank', 'heading', 'rule', 'quote', 'item', 'itemLine', 'paragraph'];

/**
 * Reads the lines into blocks. Each rule below looks at one line; a rule that
 * applies writes what it read and answers true. `open` is the paragraph, list
 * or quote still being added to.
 */
class BlockReader {
  constructor(lines) {
    this.lines = lines;
    this.index = 0;
    this.blocks = [];
    this.open = null;
  }

  /** A block that ends the open one and takes nothing after it. */
  add(block) {
    this.open = null;
    this.blocks.push(block);
  }

  /** The open block, a new one of `type` when the open one is another type. */
  openOf(type, fresh) {
    if (this.open?.type !== type) {
      this.open = fresh;
      this.blocks.push(fresh);
    }
    return this.open;
  }

  /** A fenced code block: it closes on a line closesFence accepts, or at the end of the text. */
  fence(line) {
    const fence = FENCE.exec(line);
    if (!fence) return false;
    const [, opener] = fence;
    const { lines } = this;
    const code = [];
    this.index += 1;
    while (this.index < lines.length && !closesFence(lines[this.index], opener)) {
      code.push(lines[this.index]);
      this.index += 1;
    }
    this.add({ type: 'code', lines: code });
    return true;
  }

  blank(line) {
    if (line.trim()) return false;
    this.open = null;
    return true;
  }

  heading(line) {
    const heading = HEADING.exec(line);
    if (!heading) return false;
    this.add({
      type: 'heading',
      level: heading[1].length,
      runs: parseInline(headingText(heading[2])),
    });
    return true;
  }

  rule(line) {
    if (!RULE.test(line)) return false;
    this.add({ type: 'rule' });
    return true;
  }

  quote(line) {
    const quote = QUOTE.exec(line);
    if (!quote) return false;
    this.openOf('quote', { type: 'quote', lines: [] }).lines.push(parseInline(quote[1]));
    return true;
  }

  /** A list item. */
  item(line) {
    const item = listItem(line);
    if (!item) return false;
    this.openOf('list', { type: 'list', items: [] }).items.push(item);
    return true;
  }

  /** A line under a list item, not a new item: it carries on that item. */
  itemLine(line) {
    if (this.open?.type !== 'list') return false;
    carryOn(this.open.items.at(-1), line);
    return true;
  }

  paragraph(line) {
    this.openOf('paragraph', { type: 'paragraph', lines: [] }).lines.push(parseInline(line.trim()));
    return true;
  }

  read() {
    for (this.index = 0; this.index < this.lines.length; this.index += 1) {
      const line = this.lines[this.index];
      BLOCK_RULES.some((rule) => this[rule](line));
    }
    return this.blocks;
  }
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
  return new BlockReader(lines).read();
}

/**
 * The number each item of a list shows, or null for a bulleted item, as both
 * downloads draw them. Only numbered items count; a bulleted item starts its
 * level's count again, an item starts the counts of the levels under it again,
 * and a count begins at the `start` of the item it begins with (1 when none),
 * at any level.
 */
export function listNumbers(block) {
  const counters = new Array(MAX_LIST_LEVEL + 1).fill(0);
  return block.items.map((item) => {
    counters.fill(0, item.level + 1);
    if (!item.ordered) {
      counters[item.level] = 0;
      return null;
    }
    counters[item.level] =
      counters[item.level] === 0 ? (item.start ?? 1) : counters[item.level] + 1;
    return counters[item.level];
  });
}

/** The text of some runs, without any style. */
export const runsText = (runs) => runs.map((run) => run.text).join('');
