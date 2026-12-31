/**
 * brain-capture/page-words.js: the title and short description of a page the
 * owner saved a link to, so the router can look for tag words in them (#2476,
 * "saved URLs", the second look for keywords).
 *
 * It runs only when the owner has switched it on in the captures window
 * (`readPages`, router-switch.js), because the site's server then asks another
 * website for the page. It uses the guarded fetch (http/guarded-fetch.js):
 * https only, never a private address, one deadline and one size limit. No
 * reading service and no model is used.
 *
 * What a page says is only searched for words. None of it is written into the
 * note. A page that cannot be read is not an error: the answer is empty, and
 * the capture is decided on its own words, as it is with the switch off.
 */
import { extractPageDescription, extractPageTitle } from '../content/page-head.js';
import { errorCode } from '../http/error-response.js';
import { guardedFetch, responseMediaType } from '../http/guarded-fetch.js';

/** Well inside the routing job's two minutes, so a slow site never costs a try. */
export const PAGE_TIMEOUT_MS = 10_000;
export const PAGE_MAX_BYTES = 2 * 1024 * 1024;

/** Characters of the page given to the HTML reader. Titles and descriptions are at the top, and a page built to be slow to read stays cheap. */
export const PAGE_READ_CHARS = 100_000;

const HTML_TYPES = ['text/html', 'application/xhtml+xml'];

/**
 * @param {{ fetchPage?: typeof guardedFetch, log?: { warn?: Function } }} [options]
 * @returns {(url: string) => Promise<string>} the page's words, or '' when it cannot be read
 */
export function createPageReader({ fetchPage = guardedFetch, log = {} } = {}) {
  return async (url) => {
    try {
      const { response, text } = await fetchPage(url, {
        httpsOnly: true,
        timeoutMs: PAGE_TIMEOUT_MS,
        maxBytes: PAGE_MAX_BYTES,
        headers: { 'User-Agent': 'HybridCloudWorks-Bot/1.0', Accept: 'text/html' },
      });
      if (!response.ok || !HTML_TYPES.includes(responseMediaType(response))) return '';
      const html = text().slice(0, PAGE_READ_CHARS);
      return `${extractPageTitle(html)}\n${extractPageDescription(html)}`.trim();
    } catch (error) {
      log.warn?.(`brain-capture: a saved page could not be read (${errorCode(error)}); the capture is decided on its own words.`);
      return '';
    }
  };
}
