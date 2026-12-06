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
 * The text is read once as blocks (docBlocks.js); buildDocx (docxExport.js)
 * and buildPdf (pdfExport.js, with pdfWriter.js, pdfPieces.js and pdfText.js) lay those
 * blocks out. A Word file keeps every character. A PDF is drawn with
 * the standard PDF fonts, which have the Western European letters only
 * (Latin-1): typographic quotes, dashes and the euro sign are written as
 * their plain equivalents, and any other character (another alphabet, an
 * emoji) as "?". The runbook says so, and points at the Word file for those.
 */
import { buildDocx, wordParagraphs } from './docxExport';
import { buildPdf, toPdfText, writePdfBlocks } from './pdfExport';
import { safeFileName, saveBlob } from './saveBlob';

export { buildDocx, buildPdf, saveBlob, toPdfText, wordParagraphs, writePdfBlocks };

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
