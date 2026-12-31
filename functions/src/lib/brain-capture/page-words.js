/**
 * brain-capture/page-words.js: the title and short description of a page the
 * owner saved a link to, so the router can look for tag words in them (#2476,
 * "saved URLs", the second look for keywords).
 *
 * It runs only when the owner has switched it on in the captures window
 * (`readPages`, router-switch.js), because the site's server then asks another
 * website for the page. It uses the guarded fetch (http/guarded-fetch.js):
 * https only, never a private address, and one deadline. It reads only the start
 * of the page, where the title and the description are, however long the rest
 * is. No reading service and no model is used.
 *
 * What a page says is only searched for words. None of it is written into the
 * note. A page that cannot be read is not an error: the answer is empty, and
 * the capture is decided on its own words, as it is with the switch off.
 */
import { extractPageDescription, extractPageTitle } from '../content/page-head.js';
import { errorCode } from '../http/error-response.js';
import { guardedFetchStream } from '../http/guarded-fetch.js';

/** Well inside the routing job's two minutes, so a slow site never costs a try. */
export const PAGE_TIMEOUT_MS = 10_000;

/** How much of a page is read. Titles and descriptions are at the top; past this the connection is closed. */
export const PAGE_READ_BYTES = 512 * 1024;

const HTML_TYPES = ['text/html', 'application/xhtml+xml'];

/** The start of a page as text. Leaving the loop closes the connection, so the rest is never downloaded. */
async function startOf(stream) {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of stream) {
    chunks.push(chunk);
    bytes += chunk.length;
    if (bytes >= PAGE_READ_BYTES) break;
  }
  return Buffer.concat(chunks).subarray(0, PAGE_READ_BYTES).toString('utf8');
}

/**
 * @param {{ fetchPage?: typeof guardedFetchStream, log?: { warn?: Function } }} [options]
 * @returns {(url: string) => Promise<string>} the page's words, or '' when it cannot be read
 */
export function createPageReader({ fetchPage = guardedFetchStream, log = {} } = {}) {
  return async (url) => {
    try {
      const { stream } = await fetchPage(url, {
        httpsOnly: true,
        timeoutMs: PAGE_TIMEOUT_MS,
        // The start is all that is read (startOf), so a long page is not refused for its length.
        maxBytes: Number.MAX_SAFE_INTEGER,
        allowedTypes: HTML_TYPES,
        headers: { 'User-Agent': 'HybridCloudWorks-Bot/1.0', Accept: 'text/html' },
      });
      const html = await startOf(stream);
      return `${extractPageTitle(html)}\n${extractPageDescription(html)}`.trim();
    } catch (error) {
      log.warn?.(`brain-capture: a saved page could not be read (${errorCode(error)}); the capture is decided on its own words.`);
      return '';
    }
  };
}
