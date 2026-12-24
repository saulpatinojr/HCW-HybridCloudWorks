/**
 * doc-vault/scan-pdf-read.js — starts the worker that reads one PDF and ends
 * it at its limits (scan-pdf.js says why a PDF is read in a worker). Nothing
 * here logs, and an error from here never carries the PDF library's words.
 */
import { Worker } from 'node:worker_threads';
import { MAX_SCAN_CHARS } from './scan-limits.js';

/** How long reading a PDF may take in all. At this point the worker that reads it is ended, and the file is refused. */
export const PDF_READ_BUDGET_MS = 12_000;
/** The memory the worker that reads a PDF may use (megabytes of JavaScript heap); past it the worker ends and the file is refused. */
export const PDF_WORKER_MEMORY_MB = 384;
/**
 * How much the whole process may grow while a PDF is read (megabytes), looked
 * at every PDF_MEMORY_LOOK_MS. The heap limit above does not count the
 * memory a PDF's packed page unpacks into, and a 1 MB file can unpack to
 * gigabytes; this does.
 */
export const PDF_GROWTH_LIMIT_MB = 400;
const PDF_MEMORY_LOOK_MS = 25;

/**
 * The text layer of a PDF: `{ text, more }`, where `more` says pages were
 * left unread. The read runs in a worker (scan-pdf.js says why): it is ended
 * at `budgetMs` whatever it is doing, and it has a memory limit of its own,
 * and the read is also ended when the process has grown by `growthMb`, so a
 * PDF built to take minutes or gigabytes costs this much and no more.
 * Throws a fixed error when the file cannot be opened, takes too long or
 * needs too much memory; the error never carries the PDF library's words.
 *
 * @param {Buffer} bytes
 * @param {{ budgetMs?: number, memoryMb?: number, growthMb?: number }} [options]
 */
export function readPdfText(
  bytes,
  { budgetMs = PDF_READ_BUDGET_MS, memoryMb = PDF_WORKER_MEMORY_MB, growthMb = PDF_GROWTH_LIMIT_MB } = {}
) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./scan-pdf-worker.js', import.meta.url), {
      workerData: { bytes: new Uint8Array(bytes), maxChars: MAX_SCAN_CHARS },
      resourceLimits: { maxOldGenerationSizeMb: memoryMb },
      // Nothing the worker prints reaches this process's log.
      stdout: true,
      stderr: true,
    });
    let settled = false;
    const settle = (act, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      clearInterval(watch);
      // Ending the thread is what stops a read that will not stop itself.
      worker.terminate().catch(() => {});
      act(value);
    };
    const failed = () => settle(reject, new Error('pdf not read'));
    const timer = setTimeout(failed, budgetMs);
    const startedAt = process.memoryUsage.rss();
    const watch = setInterval(() => {
      if (process.memoryUsage.rss() - startedAt > growthMb * 1024 * 1024) failed();
    }, PDF_MEMORY_LOOK_MS);
    worker.once('message', (answer) =>
      answer?.ok === true ? settle(resolve, { text: String(answer.text ?? ''), more: answer.more === true }) : failed()
    );
    // A crash, or the memory limit: the error's own text is not kept.
    worker.once('error', failed);
    worker.once('exit', failed);
  });
}
