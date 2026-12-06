/**
 * Cuts a Doc Vault document's text into measured pieces and wraps them into
 * lines, for pdfWriter.js. Every function takes the jsPDF document, because
 * a piece's width depends on the font set on it.
 */
import { toPdfText } from './pdfText';

const fontStyle = ({ bold, italic }) => {
  if (bold && italic) return 'bolditalic';
  if (bold) return 'bold';
  return italic ? 'italic' : 'normal';
};

/** Sets the font for a run's style: Courier for code, Helvetica otherwise. */
export function setPdfFont(pdf, { bold, italic, code }, size) {
  pdf.setFont(code ? 'courier' : 'helvetica', fontStyle({ bold, italic }));
  pdf.setFontSize(size);
}

/**
 * Whitespace in the current font. In prose a run of it is one space a line
 * may break at and drops at its ends; in code it is kept as written, so an
 * indent survives, and it is drawn like any other text.
 */
function spacePiece(pdf, part, style) {
  const text = style.code ? part : ' ';
  return { text, style, space: !style.code, width: pdf.getTextWidth(text) };
}

/**
 * A word in the current font, cut into parts no wider than `width` (each at
 * least one character). One pass that adds up each character's width, so an
 * unbroken 20,000-character string costs the same per character as a short
 * one; measuring every shorter prefix again was cubic and hung the tab.
 */
export function cutToFit(pdf, word, width) {
  if (pdf.getTextWidth(word) <= width) return [word];
  const widths = new Map();
  const widthOf = (char) => {
    if (!widths.has(char)) widths.set(char, pdf.getTextWidth(char));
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

/** One run's words and spaces, each with its style and width; a long word is cut to fit. */
function runPieces(pdf, run, size, width, extra) {
  const style = { ...run, italic: run.italic || extra.italic, bold: run.bold || extra.bold };
  const out = [];
  for (const part of toPdfText(run.text).split(/(\s+)/)) {
    if (!part) continue;
    setPdfFont(pdf, style, size);
    if (/^\s+$/.test(part)) {
      out.push(spacePiece(pdf, part, style));
      continue;
    }
    for (const text of cutToFit(pdf, part, width)) {
      out.push({ text, style, width: pdf.getTextWidth(text) });
    }
  }
  return out;
}

/** The runs cut into words and spaces, each with its style, a long word cut to fit; code keeps its spaces. */
export function toPieces(pdf, runs, size, width, extra) {
  return runs.flatMap((run) => runPieces(pdf, run, size, width, extra));
}

/** A line without the breakable spaces at its end. */
function trimmed(line) {
  const out = [...line];
  while (out.length && out.at(-1).space) out.pop();
  return out;
}

/**
 * Pieces wrapped into lines no wider than `width`: a breakable space never
 * starts a line and is dropped at a line's end. Always at least one line, so
 * an empty paragraph still takes its place.
 */
export function wrapPieces(pieces, width) {
  const lines = [];
  let line = [];
  let used = 0;
  for (const piece of pieces) {
    if (piece.space && line.length === 0) continue;
    if (used + piece.width > width && line.length) {
      lines.push(trimmed(line));
      line = [];
      used = 0;
      if (piece.space) continue;
    }
    line.push(piece);
    used += piece.width;
  }
  if (line.length || lines.length === 0) lines.push(trimmed(line));
  return lines;
}

/** Neighbouring pieces of one style joined, so the PDF's text copies out as it reads. */
export function mergeSegments(line) {
  const segments = [];
  for (const piece of line) {
    const last = segments.at(-1);
    if (last && last.style === piece.style) {
      last.text += piece.text;
      last.width += piece.width;
      last.space = false;
    } else segments.push({ ...piece });
  }
  return segments;
}
