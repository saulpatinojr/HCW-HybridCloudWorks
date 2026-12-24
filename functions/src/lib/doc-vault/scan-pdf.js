/**
 * Reading the text layer of a PDF, the part that runs the PDF library
 * (2026-12-24). It is in its own file because it never runs on the server's
 * main thread: scan-pdf-worker.js runs it in a worker (a second thread with
 * its own memory limit), and scan-text.js `readPdfText` starts that worker
 * and stops it at a deadline. A PDF can be built so that one page takes
 * minutes and gigabytes to read, and nothing inside the read can stop that:
 * only ending the thread can.
 */

export const MAX_PDF_PAGES = 40;
/** How long the page loop goes on before it stops with what it has. One page is not bounded by this; the worker's deadline is what bounds it. */
export const PDF_PAGES_BUDGET_MS = 8_000;

/** One page's text: its pieces in order, a new line where the PDF ends one. */
const pageText = (content) =>
  content.items.map((item) => `${item.str ?? ''}${item.hasEOL ? '\n' : ''}`).join('');

/**
 * The text layer of a PDF: `{ text, more }`, where `more` says pages were
 * left unread (the page cap, the character cap or the time). Throws when the
 * bytes are not a PDF that can be opened.
 *
 * @param {Uint8Array} bytes
 * @param {{ maxChars: number, now?: () => number }} options
 */
export async function readPdfPages(bytes, { maxChars, now = Date.now }) {
  const { getDocumentProxy } = await import('unpdf');
  const stopAt = now() + PDF_PAGES_BUDGET_MS;
  // verbosity 0: the PDF reader writes nothing to the console, so nothing of a document reaches a log.
  const pdf = await getDocumentProxy(new Uint8Array(bytes), { verbosity: 0, isEvalSupported: false });
  try {
    const pages = Math.min(pdf.numPages, MAX_PDF_PAGES);
    let text = '';
    let read = 0;
    while (read < pages && text.length <= maxChars && now() < stopAt) {
      read += 1;
      const page = await pdf.getPage(read);
      text += `${pageText(await page.getTextContent())}\n\n`;
    }
    return { text, more: read < pdf.numPages };
  } finally {
    // Let go of the file's memory; a failure to do so changes nothing that was read.
    await Promise.resolve(pdf.loadingTask?.destroy?.()).catch(() => {});
  }
}
