/**
 * The worker that reads one PDF (scan-pdf.js says why it is a worker). It is
 * handed the file's bytes, answers `{ ok: true, text, more }` or
 * `{ ok: false }`, and writes nothing to a log: a failure is one fixed
 * answer, never the library's own words, which could quote the document.
 */
import { parentPort, workerData } from 'node:worker_threads';
import { readPdfPages } from './scan-pdf.js';

try {
  const { text, more } = await readPdfPages(workerData.bytes, { maxChars: workerData.maxChars });
  // Only as much as the caller keeps crosses back, plus one character so it can tell the text was cut.
  parentPort.postMessage({ ok: true, text: text.slice(0, workerData.maxChars + 1), more });
} catch {
  parentPort.postMessage({ ok: false });
}
