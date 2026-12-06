/**
 * Lays a Doc Vault document's text out on PDF pages with jsPDF, for
 * pdfExport.js: the page's size and margins, the fonts, wrapping and links.
 */
import { toPdfText } from './pdfText';

export const PAGE = { width: 612, height: 792, margin: 72 }; // US Letter, one-inch margins
export const BODY_SIZE = 11;
export const HEADING_SIZES = [20, 16, 13.5, 12, 11, 11];
const LINE = 1.4;
export const INDENT = 20;
const LINK_COLOR = [0, 70, 160];

const fontStyle = ({ bold, italic }) => {
  if (bold && italic) return 'bolditalic';
  if (bold) return 'bold';
  return italic ? 'italic' : 'normal';
};

/**
 * Lays text out on pages with jsPDF: words wrap at the right margin, a page
 * is added when the next line would not fit, and a link is a clickable area
 * over its words.
 */
export class PdfWriter {
  constructor(pdf) {
    this.pdf = pdf;
    this.y = PAGE.margin;
    this.right = PAGE.width - PAGE.margin;
  }

  setFont({ bold, italic, code }, size) {
    this.pdf.setFont(code ? 'courier' : 'helvetica', fontStyle({ bold, italic }));
    this.pdf.setFontSize(size);
  }

  /** Room for a line of `height`, on a new page when this one is full. */
  room(height) {
    if (this.y + height > PAGE.height - PAGE.margin) {
      this.pdf.addPage();
      this.y = PAGE.margin;
    }
  }

  /** The runs cut into words and spaces, each with its style, a long word cut to fit; code keeps its spaces. */
  pieces(runs, size, width, extra) {
    const out = [];
    for (const run of runs) {
      const style = { ...run, italic: run.italic || extra.italic, bold: run.bold || extra.bold };
      for (const part of toPdfText(run.text).split(/(\s+)/)) {
        if (!part) continue;
        this.setFont(style, size);
        if (/^\s+$/.test(part)) {
          out.push(this.spacePiece(part, style));
          continue;
        }
        for (const text of this.cutToFit(part, width)) {
          out.push({ text, style, width: this.pdf.getTextWidth(text) });
        }
      }
    }
    return out;
  }

  /**
   * Whitespace in the current font. In prose a run of it is one space a line
   * may break at and drops at its ends; in code it is kept as written, so an
   * indent survives, and it is drawn like any other text.
   */
  spacePiece(part, style) {
    const text = style.code ? part : ' ';
    return { text, style, space: !style.code, width: this.pdf.getTextWidth(text) };
  }

  /**
   * A word in the current font, cut into parts no wider than `width` (each at
   * least one character). One pass that adds up each character's width, so an
   * unbroken 20,000-character string costs the same per character as a short
   * one; measuring every shorter prefix again was cubic and hung the tab.
   */
  cutToFit(word, width) {
    if (this.pdf.getTextWidth(word) <= width) return [word];
    const widths = new Map();
    const widthOf = (char) => {
      if (!widths.has(char)) widths.set(char, this.pdf.getTextWidth(char));
      return widths.get(char);
    };
    const parts = [];
    let start = 0;
    let used = 0;
    for (let at = 0; at < word.length; at += 1) {
      const step = widthOf(word[at]);
      if (at > start && used + step > width) {
        parts.push(word.slice(start, at));
        start = at;
        used = 0;
      }
      used += step;
    }
    parts.push(word.slice(start));
    return parts;
  }

  /** One line of pieces drawn at `left`, links underlined and clickable. */
  drawLine(line, left, size) {
    const height = size * LINE;
    this.room(height);
    const baseline = this.y + size;
    let x = left;
    // Words of one run are drawn as one string, so the PDF's text copies out as it reads.
    const segments = [];
    for (const piece of line) {
      const last = segments.at(-1);
      if (last && last.style === piece.style) {
        last.text += piece.text;
        last.width += piece.width;
        last.space = false;
      } else segments.push({ ...piece });
    }
    for (const piece of segments) {
      this.setFont(piece.style, size);
      if (piece.style.link) this.pdf.setTextColor(...LINK_COLOR);
      this.pdf.text(piece.text, x, baseline);
      if (piece.style.link && !piece.space) {
        this.pdf.setDrawColor(...LINK_COLOR);
        this.pdf.setLineWidth(0.5);
        this.pdf.line(x, baseline + 1.5, x + piece.width, baseline + 1.5);
        this.pdf.link(x, this.y, piece.width, height, { url: piece.style.link });
      }
      this.pdf.setTextColor(0, 0, 0);
      x += piece.width;
    }
    this.y += height;
    return { baseline, page: this.pdf.getCurrentPageInfo().pageNumber };
  }

  /** Runs wrapped between `left` and the right margin. Returns where the first line went: { baseline, page }. */
  write(runs, { left = PAGE.margin, size = BODY_SIZE, bold = false, italic = false } = {}) {
    const width = this.right - left;
    const pieces = this.pieces(runs, size, width, { bold, italic });
    let line = [];
    let used = 0;
    let first = null;
    const emit = () => {
      while (line.length && line.at(-1).space) line.pop();
      const at = this.drawLine(line, left, size);
      first ??= at;
      line = [];
      used = 0;
    };
    for (const piece of pieces) {
      if (piece.space && line.length === 0) continue;
      if (used + piece.width > width && line.length) emit();
      if (piece.space && line.length === 0) continue;
      line.push(piece);
      used += piece.width;
    }
    if (line.length || first === null) emit();
    return first;
  }

  gap(points) {
    this.y += points;
  }

  rule() {
    this.room(12);
    this.pdf.setDrawColor(160, 160, 160);
    this.pdf.setLineWidth(0.75);
    this.pdf.line(PAGE.margin, this.y + 6, this.right, this.y + 6);
    this.y += 12;
  }
}
