/**
 * cert-retirements/reader.js: opens one provider's own pages and answers the
 * retirements they state, with the pages that could not be read.
 *
 * A page counts as unread when it does not answer, when it is not the page it
 * should be (it never says the certification's name), or when it gives two
 * different last days for one exam. "Unread" is never taken for "nothing is
 * retiring".
 */
import { guardedFetch } from '../http/guarded-fetch.js';
import { mentions, readableText, retirementsOnPage } from './dates.js';
import { microsoftExamCode, microsoftRetirements } from './microsoft.js';
import { CERT_PAGES, MICROSOFT_LIST_URL } from './pages.js';

const PAGES_AT_ONCE = 3;
const PAGE_TIMEOUT_MS = 15_000;
const PAGE_MAX_BYTES = 6 * 1024 * 1024;
const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (compatible; HCW-Bot/1.0)',
  Accept: 'text/html,application/xhtml+xml',
  'Accept-Language': 'en-US,en;q=0.9',
};

/** A page's HTML, or null when it does not answer with a page. */
async function readPage(fetchPage, url) {
  try {
    const answer = await fetchPage(url, {
      httpsOnly: true,
      timeoutMs: PAGE_TIMEOUT_MS,
      maxBytes: PAGE_MAX_BYTES,
      headers: HEADERS,
    });
    return answer.response.ok ? answer.text() : null;
  } catch {
    return null;
  }
}

/** Runs `work` over `list`, a few at a time, and answers in the list's order. */
async function eachOf(list, work) {
  const answers = [];
  for (let at = 0; at < list.length; at += PAGES_AT_ONCE) {
    answers.push(...(await Promise.all(list.slice(at, at + PAGES_AT_ONCE).map(work))));
  }
  return answers;
}

const slugOf = (url) => new URL(url).pathname.split('/').filter(Boolean).pop();

/** The code of the version a page says is ending: `SAP-C02` as written, or `TA-003` for a page that writes only `003`. */
const codeOf = (version, page) =>
  version && /^\d{3}$/.test(version) ? page.code.replace(/\d{3}$/, version) : version || page.code;

/** One certification's own page. */
async function readCertPage(fetchPage, page, provider, today) {
  const html = await readPage(fetchPage, page.url);
  const text = html === null ? '' : readableText(html);
  if (!mentions(text, page.says)) return { found: [], unread: [page.url] };
  const { found, unclear } = retirementsOnPage(text, today);
  if (unclear) return { found: [], unread: [page.url] };
  return {
    unread: [],
    found: found.map(({ retiresOn, version, evidence }) => {
      const code = codeOf(version, page);
      return { id: `${provider}:${slugOf(page.url)}:${code}`, code, name: page.name, url: page.url, source: page.url, retiresOn, evidence };
    }),
  };
}

/** Microsoft's own list, then the exam code from each listed certification's page. */
async function readMicrosoft(fetchPage, today) {
  const html = await readPage(fetchPage, MICROSOFT_LIST_URL);
  const rows = html === null ? null : microsoftRetirements(html, today);
  if (rows === null) return { found: [], unread: [MICROSOFT_LIST_URL] };
  // GitHub's certifications are read on their own pages, as GitHub's.
  const github = new Set(CERT_PAGES.github.map(({ url }) => url));
  const own = rows.filter(({ url }) => !github.has(url));
  const found = await eachOf(own, async (row) => {
    const page = await readPage(fetchPage, row.url);
    // The date stands without the code; the name alone still says which one it is.
    return { ...row, id: `azure:${slugOf(row.url)}`, source: MICROSOFT_LIST_URL, code: page === null ? null : microsoftExamCode(page) };
  });
  return { found, unread: [] };
}

/**
 * Read one provider.
 *
 * @param {string} provider a key of CERT_PAGES
 * @param {string} today `YYYY-MM-DD`
 * @param {typeof guardedFetch} [fetchPage]
 * @returns {Promise<{ found: object[], unread: string[] }>}
 */
export async function readProvider(provider, today, fetchPage = guardedFetch) {
  if (provider === 'azure') return readMicrosoft(fetchPage, today);
  const pages = await eachOf(CERT_PAGES[provider], (page) => readCertPage(fetchPage, page, provider, today));
  return { found: pages.flatMap(({ found }) => found), unread: pages.flatMap(({ unread }) => unread) };
}
