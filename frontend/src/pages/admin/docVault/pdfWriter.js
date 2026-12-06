/**
 * Lays a Doc Vault document's text out on PDF pages with jsPDF, for
 * pdfExport.js: the page's size and margins, the fonts, wrapping and links.
 */
import { mergeSegments, setPdfFont, toPieces, wrapPieces } from './pdfPieces';

export const PAGE = { width: 612, height: 792, margin: 72 }; // US Letter, one-inch margins
export const BODY_SIZE = 11;
export const HEADING_SIZES = [20, 16, 13.5, 12, 11, 11];
const LINE = 1.4;
export const INDENT = 20;
const LINK_COLOR = [0, 70, 160];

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

  setFont(style, size) {
    setPdfFont(this.pdf, style, size);
  }

  /** Room for a line of `height`, on a new page when this one is full. */
  room(height) {
    if (this.y + height > PAGE.height - PAGE.margin) {
      this.pdf.addPage();
      this.y = PAGE.margin;
    }
  }

  /** One line of pieces drawn at `left`, links underlined and clickable. */
  drawLine(line, left, size) {
    const height = size * LINE;
    this.room(height);
    const baseline = this.y + size;
    let x = left;
    // Words of one run are drawn as one string, so the PDF's text copies out as it reads.
    const segments = mergeSegments(line);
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
    const pieces = toPieces(this.pdf, runs, size, width, { bold, italic });
    let first = null;
    for (const line of wrapPieces(pieces, width)) {
      const at = this.drawLine(line, left, size);
      first ??= at;
    }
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
