/**
 * The Doc Vault's "Download .docx" and "Download .pdf" (owner decision
 * 2026-12-05): a Word or PDF file made in the browser from the text on the
 * screen. Nothing is sent anywhere; the file is made here and handed to the
 * browser's own download.
 *
 * This module is loaded only when a Download button is pressed
 * (DownloadButtons.jsx imports it with import()), and it loads each library
 * the same way, so neither library is part of what an admin page downloads
 * until someone asks for a file. vite.config.js leaves both out of its named
 * chunks, so the bundler gives each a lazy chunk of its own
 * (scripts/check-bundle.mjs checks that after every build).
 *
 * The text is read once as blocks (docBlocks.js); buildDocx and buildPdf lay
 * those blocks out. A Word file keeps every character. A PDF is drawn with
 * the standard PDF fonts, which have the Western European letters only
 * (Latin-1): typographic quotes, dashes and the euro sign are written as
 * their plain equivalents, and any other character (another alphabet, an
 * emoji) as "?". The runbook says so, and points at the Word file for those.
 */
import { parseBlocks } from './docBlocks';
import { safeFileName, saveBlob } from './saveBlob';

export { saveBlob };

// ── the file's name ────────────────────────────────────────────────────────

/**
 * A file name from a title: the characters Windows and macOS refuse are
 * dropped, spaces are squeezed, and an empty result is "document"
 * (saveBlob.js safeFileName, which an attached file's download uses too).
 * @param {string} title
 * @param {'docx'|'pdf'} extension
 */
export function fileNameFor(title, extension) {
  return safeFileName(title, extension);
}

// ── Word ───────────────────────────────────────────────────────────────────

const CODE_FONT = 'Courier New';
const HEADING_LEVELS = [
  'HEADING_1',
  'HEADING_2',
  'HEADING_3',
  'HEADING_4',
  'HEADING_5',
  'HEADING_6',
];
const NUMBERING = 'doc-vault-numbered';
const BULLETS = 'doc-vault-bullets';

function numberingConfig(lib) {
  const levels = (format, text) =>
    [0, 1, 2].map((level) => ({
      level,
      format,
      text: text(level),
      alignment: lib.AlignmentType.START,
      style: { paragraph: { indent: { left: 720 * (level + 1), hanging: 360 } } },
    }));
  return {
    config: [
      {
        reference: NUMBERING,
        levels: levels(lib.LevelFormat.DECIMAL, (level) => `%${level + 1}.`),
      },
      {
        reference: BULLETS,
        levels: levels(lib.LevelFormat.BULLET, (level) => ['\u2022', '\u25e6', '\u2022'][level]),
      },
    ],
  };
}

/** Runs as Word text, a link as a link. `first` is false for a line after a line break. */
function wordRuns(lib, runs, { breakBefore = false, italic = false } = {}) {
  const children = [];
  runs.forEach((run, index) => {
    const options = {
      text: run.text,
      bold: run.bold,
      italics: run.italic || italic,
      ...(run.code ? { font: CODE_FONT } : {}),
      ...(breakBefore && index === 0 ? { break: 1 } : {}),
    };
    if (run.link) {
      children.push(
        new lib.ExternalHyperlink({
          link: run.link,
          children: [new lib.TextRun({ ...options, style: 'Hyperlink' })],
        })
      );
    } else {
      children.push(new lib.TextRun(options));
    }
  });
  if (breakBefore && runs.length === 0) children.push(new lib.TextRun({ text: '', break: 1 }));
  return children;
}

/** Several lines as one paragraph's children, a line break between each. */
const wordLines = (lib, lines, extra) =>
  lines.flatMap((runs, index) => wordRuns(lib, runs, { ...extra, breakBefore: index > 0 }));

/** The Word paragraphs for the blocks. Each numbered list starts again at 1. */
export function wordParagraphs(lib, blocks) {
  const paragraphs = [];
  let listNumber = 0;
  for (const block of blocks) {
    if (block.type === 'heading') {
      paragraphs.push(
        new lib.Paragraph({
          heading: lib.HeadingLevel[HEADING_LEVELS[block.level - 1]],
          children: wordRuns(lib, block.runs),
        })
      );
    } else if (block.type === 'paragraph') {
      paragraphs.push(new lib.Paragraph({ children: wordLines(lib, block.lines) }));
    } else if (block.type === 'list') {
      listNumber += 1;
      for (const item of block.items) {
        paragraphs.push(
          new lib.Paragraph({
            numbering: {
              reference: item.ordered ? NUMBERING : BULLETS,
              level: item.level,
              ...(item.ordered ? { instance: listNumber } : {}),
            },
            children: wordRuns(lib, item.runs),
          })
        );
      }
    } else if (block.type === 'quote') {
      paragraphs.push(
        new lib.Paragraph({
          indent: { left: 720 },
          border: { left: { style: lib.BorderStyle.SINGLE, size: 12, color: 'AAAAAA', space: 8 } },
          children: wordLines(lib, block.lines, { italic: true }),
        })
      );
    } else if (block.type === 'code') {
      paragraphs.push(
        new lib.Paragraph({
          children: block.lines.map(
            (line, index) =>
              new lib.TextRun({ text: line, font: CODE_FONT, ...(index > 0 ? { break: 1 } : {}) })
          ),
        })
      );
    } else if (block.type === 'rule') {
      paragraphs.push(
        new lib.Paragraph({
          border: {
            bottom: { style: lib.BorderStyle.SINGLE, size: 6, color: '999999', space: 1 },
          },
          children: [],
        })
      );
    }
  }
  return paragraphs;
}

/**
 * A Word file of the text.
 * @param {{ title: string, body: string }} doc
 * @param {object} [lib] the docx library (a test passes it; the page loads it)
 * @returns {Promise<Blob>}
 */
export async function buildDocx({ title, body }, lib) {
  const docx = lib ?? (await import('docx'));
  const blocks = parseBlocks(body);
  const document = new docx.Document({
    title: String(title ?? ''),
    creator: '',
    numbering: numberingConfig(docx),
    sections: [{ children: wordParagraphs(docx, blocks) }],
  });
  return docx.Packer.toBlob(document);
}

// ── PDF ────────────────────────────────────────────────────────────────────

/**
 * Characters the standard PDF fonts lack, written as their plain equivalents.
 * Written as escapes, so no invisible space hides in the source.
 */
const PLAIN_EQUIVALENTS = new Map([
  ['\u2018', "'"],
  ['\u2019', "'"],
  ['\u201a', "'"],
  ['\u2032', "'"],
  ['\u201c', '"'],
  ['\u201d', '"'],
  ['\u201e', '"'],
  ['\u2033', '"'],
  ['\u2013', '-'],
  ['\u2014', '-'],
  ['\u2212', '-'],
  ['\u2026', '...'],
  ['\u2022', '\u00b7'],
  ['\u20ac', 'EUR'],
  ['\u2122', '(TM)'],
  ['\u00a0', ' '],
  ['\u202f', ' '],
  ['\u2009', ' '],
  ['\t', '    '],
]);
const NEEDS_EQUIVALENT = new RegExp(`[${[...PLAIN_EQUIVALENTS.keys()].join('')}]`, 'g');

/**
 * Text the standard PDF fonts can draw: Latin-1 only. A character with a
 * plain equivalent becomes it; any other is "?", so a reader sees that
 * something was there.
 */
export function toPdfText(text) {
  return String(text ?? '')
    .normalize('NFC')
    .replace(NEEDS_EQUIVALENT, (c) => PLAIN_EQUIVALENTS.get(c))
    .replace(/[^\x20-\x7e\xa1-\xff]/gu, '?');
}

const PAGE = { width: 612, height: 792, margin: 72 }; // US Letter, one-inch margins
const BODY_SIZE = 11;
const HEADING_SIZES = [20, 16, 13.5, 12, 11, 11];
const LINE = 1.4;
const INDENT = 20;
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
class PdfWriter {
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

  /** The runs cut into words and spaces, each with its style, a long word cut to fit. */
  pieces(runs, size, width, extra) {
    const out = [];
    for (const run of runs) {
      const style = { ...run, italic: run.italic || extra.italic, bold: run.bold || extra.bold };
      for (const part of toPdfText(run.text).split(/(\s+)/)) {
        if (!part) continue;
        this.setFont(style, size);
        if (/^\s+$/.test(part)) {
          out.push({ text: ' ', style, space: true, width: this.pdf.getTextWidth(' ') });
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

function writeList(writer, block) {
  const counters = [0, 0, 0];
  for (const item of block.items) {
    counters[item.level] += 1;
    counters.fill(0, item.level + 1);
    const left = PAGE.margin + INDENT * (item.level + 1);
    const first = writer.write(item.runs, { left });
    // The marker sits beside the item's first line, on the page that line went to.
    const current = writer.pdf.getCurrentPageInfo().pageNumber;
    writer.pdf.setPage(first.page);
    writer.setFont({}, BODY_SIZE);
    if (item.ordered) {
      writer.pdf.text(`${counters[item.level]}.`, left - 4, first.baseline, { align: 'right' });
    } else {
      writer.pdf.circle(left - 8, first.baseline - BODY_SIZE * 0.3, 1.6, 'F');
    }
    writer.pdf.setPage(current);
  }
}

/** The blocks written onto the PDF. */
export function writePdfBlocks(pdf, blocks) {
  const writer = new PdfWriter(pdf);
  blocks.forEach((block, index) => {
    if (block.type === 'heading') {
      const size = HEADING_SIZES[block.level - 1];
      if (index > 0) writer.gap(size * 0.4);
      writer.write(block.runs, { size, bold: true });
      writer.gap(size * 0.3);
    } else if (block.type === 'paragraph') {
      for (const runs of block.lines) writer.write(runs);
      writer.gap(BODY_SIZE * 0.6);
    } else if (block.type === 'list') {
      writeList(writer, block);
      writer.gap(BODY_SIZE * 0.6);
    } else if (block.type === 'quote') {
      const top = writer.y;
      const page = pdf.getNumberOfPages();
      for (const runs of block.lines)
        writer.write(runs, { left: PAGE.margin + INDENT, italic: true });
      if (page === pdf.getNumberOfPages()) {
        pdf.setDrawColor(170, 170, 170);
        pdf.setLineWidth(2);
        pdf.line(PAGE.margin + 6, top + 2, PAGE.margin + 6, writer.y - 2);
      }
      writer.gap(BODY_SIZE * 0.6);
    } else if (block.type === 'code') {
      for (const line of block.lines) writer.write([{ text: line, code: true }], { size: 9.5 });
      writer.gap(BODY_SIZE * 0.6);
    } else if (block.type === 'rule') {
      writer.rule();
    }
  });
  return writer;
}

/**
 * A PDF file of the text.
 * @param {{ title: string, body: string }} doc
 * @param {Function} [JsPdf] the jsPDF class (a test passes it; the page loads it)
 * @returns {Promise<Blob>}
 */
export async function buildPdf({ title, body }, JsPdf) {
  const Pdf = JsPdf ?? (await import('jspdf')).jsPDF;
  const pdf = new Pdf({ unit: 'pt', format: 'letter' });
  pdf.setProperties({ title: toPdfText(title), creator: '' });
  writePdfBlocks(pdf, parseBlocks(body));
  return pdf.output('blob');
}

// ── the download ───────────────────────────────────────────────────────────

/**
 * Makes the file and starts its download.
 * @param {'docx'|'pdf'} kind
 * @param {{ title: string, body: string }} doc
 */
export async function downloadDocument(kind, doc) {
  const blob = kind === 'pdf' ? await buildPdf(doc) : await buildDocx(doc);
  saveBlob(blob, fileNameFor(doc.title, kind));
}
