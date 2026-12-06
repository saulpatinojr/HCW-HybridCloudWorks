/**
 * One line of a document's Markdown read as runs, for the Word and PDF
 * downloads (docBlocks.js reads the blocks): bold, italic, code and links.
 * The line is read once, left to right; docInlineScan.js holds the bounded
 * looks ahead.
 */
import {
  ESCAPABLE,
  closingTicks,
  indexWithin,
  isExportableLink,
  isSpace,
  isWordChar,
  markerCounts,
  readLink,
  runLength,
} from './docInlineScan';

export { isExportableLink };

/** Do two runs carry the same style, so the second can join the first? */
const STYLE_KEYS = ['bold', 'italic', 'link'];
const notCode = (run) => !run.code;
const sameStyle = (a, b) => [a, b].every(notCode) && STYLE_KEYS.every((key) => a[key] === b[key]);

/** The rules InlineReader tries at each character, in order. */
const INLINE_RULES = ['escaped', 'code', 'image', 'link', 'address', 'emphasis'];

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

  /**
   * A code span: it closes on a run of as many backticks as opened it, and
   * one space each side is dropped when both are there (CommonMark). A run
   * with no closing run is plain text.
   */
  code() {
    const { text, i } = this;
    if (text[i] !== '`') return false;
    const length = runLength(text, '`', i);
    const close = closingTicks(text, i + length, length);
    if (close < 0) {
      this.buffer += text.slice(i, i + length);
      this.i += length;
      return true;
    }
    let value = text.slice(i + length, close);
    if (/^ [^]*[^ ][^]* $/.test(value)) value = value.slice(1, -1);
    this.flush();
    this.push(value, { code: true });
    this.i = close + length;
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
      // The first rule that applies reads the character; the order matters.
      const applied = INLINE_RULES.some((rule) => this[rule]());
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
