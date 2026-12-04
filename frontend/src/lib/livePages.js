/**
 * What counts as a published live page, and where it lives.
 *
 * One rule, in one place, because three surfaces have to agree about it: the
 * Live Pages report, the Social Hub's composer and the Link Hub's push list
 * all answer "which pages exist" and would be wrong in different ways if they
 * drifted. Until #577 each carried its own copy, with a comment in two of them
 * asserting they matched LivePagesPage — a coupling nothing enforced.
 *
 * THE FOURTH FALLBACK IS NOW HERE (ADR 0033 §2, "two getLiveUrl"). Until
 * 2026-10-03 LivePagesPage kept its own resolver with one more step than the
 * hubs had: when no explicit URL field is set, derive the URL from the
 * record's provider and slug (`getContentPublicPath`). A page reachable only
 * that way appeared on the Live Pages report and was invisible to the
 * composer and the push list. Decided for the fallback: a live record with a
 * provider and a slug IS served at that path (the site's blog, framework,
 * architecture and code routes are built from exactly those two fields), so
 * a hub that could not see it was missing a real page. The page copy is gone.
 *
 * THE SERVER FOLLOWS THE SAME RULE (#1976). The record picker's rows and the
 * evidence import work out a live piece's address on the server, and until
 * #1976 they did it their own way: a different field order, and without the
 * last two steps. The rule is now written once on the server
 * (functions/src/lib/cms/piece-address.js, whose header has it in full), and
 * `getLiveUrl` below is this build's copy of it, because the browser cannot
 * load a server file. pieceAddressMirror.test.js runs the two over every
 * combination of the fields and fails when they differ, so change the server
 * file first and then this one.
 *
 * What the copy changed here: the answer is now always a whole web address
 * (http:// or https://, no space in it) or ''. Before, the first filled-in
 * field came back as it was, whatever it held. A piece whose fields hold
 * whole addresses gets the same answer as before. A field that holds a path
 * on the site instead (`/azure/blog/a-slug`) now gives that page's whole
 * address, the spaces around a value are dropped, and any other value is
 * passed over for the next field.
 */
import { getContentPublicPath } from './contentModel.js';
import { canonicalizeProvider, isCanonicalProvider } from './providers.js';

/** The fields that may already hold the whole address, in the order they are trusted. */
export const LIVE_URL_FIELDS = Object.freeze([
  'slugPageUrl',
  'publishedUrl',
  'blogUrl',
  'publicUrl',
]);

export const SITE_ORIGIN = 'https://hybridcloudworks.com';

/** Whether text can be read as an address at all. */
function parses(text) {
  try {
    return Boolean(new URL(text));
  } catch {
    return false;
  }
}

/**
 * A value as a whole web address, without the spaces around it, or '' when
 * it is not one: not text, not http:// or https://, a space inside, or
 * something that cannot be read as an address.
 */
export function wholeAddress(value) {
  const text = typeof value === 'string' ? value.trim() : '';
  return /^https?:\/\/\S+$/i.test(text) && parses(text) ? text : '';
}

/**
 * A path on the site (with or without its leading slash) as a whole web
 * address; '' for no path. The curated path is read with this, and so is the
 * path a piece's provider and slug give. A value that is already a whole web
 * address is taken as it is and never joined to the site's address (#1991),
 * as the server's `siteAddress` does.
 */
export function curatedUrl(path) {
  const text = path ? String(path).trim() : '';
  if (!text) return '';
  if (/^https?:\/\//i.test(text)) return wholeAddress(text);
  return wholeAddress(`${SITE_ORIGIN}${text.startsWith('/') ? text : `/${text}`}`);
}

/**
 * The path a record's provider, kind and slug give, only for a provider the
 * site has pages for (#1991): `/examplecloud/blog/<slug>` is served by no
 * route, so a record filed under an unknown provider gets no address from
 * this step. The server's `derivedPath` (piece-address.js) does the same.
 */
function sitePublicPath(item) {
  const provider = canonicalizeProvider(
    item['Cloud Provider'] || item.cloudProvider || item.provider || ''
  );
  return isCanonicalProvider(provider) ? getContentPublicPath(item) : '';
}

/**
 * What one of the four address fields gives: the whole address it holds, or
 * the page on the site when it holds a path that starts with one slash, or
 * '' for anything else.
 */
function storedAddress(value) {
  const text = typeof value === 'string' ? value.trim() : '';
  return /^\/(?!\/)/.test(text) ? curatedUrl(text) : wholeAddress(text);
}

/**
 * The published statuses the public site admits
 * (functions/src/lib/public-read-rules.js PUBLIC_STATUSES).
 */
export const PUBLIC_STATUSES = new Set([
  'published',
  'published_blog',
  'published_news',
  'published_both',
]);

/**
 * A live page: one a visitor can open. This is the public site's own rule
 * (functions/src/lib/public-read-rules.js isPublicDocument), written again
 * because the browser cannot load a server file; liveRuleMirror.test.js runs
 * the two over every shape a record can have and fails when they differ.
 *
 * Soft-deletion is checked first and wins outright: a record can still say
 * `Live` while it is in the delete window, and the public site no longer
 * serves it. A draft (`drafting`) is never live, whatever else it says. Then
 * any of three says live: the `Live` flag, the older `Status: 'Live'`, or a
 * published status the public site admits.
 *
 * ONE RULE SINCE #1992. Until then this function had its own answer: a bare
 * `published` status was not live, every `published_*` status was, and a
 * draft marked Live was live. The public site answered the other way round
 * on all three, so Live Pages, the Link Hub and the Social Hub could list a
 * different set of pages from the ones a visitor could open and the ones the
 * pickers, the evidence import and the next-step links offered. Live Pages
 * lists what a visitor can open, so it does not list a record that is marked
 * live but that the public site does not serve (a draft marked Live, or an
 * unknown `published_*` status without the flag): such a record is not a
 * page anyone can reach, and the Editor and the Review Queue still show it.
 */
export function isLiveRecord(item) {
  if (!item || item.softDeletedAt || item.softDeleteExpiresAt) return false;
  const status = String(item.contentStatus || '');
  if (status === 'drafting') return false;
  return item.Live === true || item.Status === 'Live' || PUBLIC_STATUSES.has(status);
}

/**
 * Where a live page is, for every surface that lists them: a whole web
 * address, or '' when the page has none.
 *
 * The first of these that gives a whole web address is the answer: the four
 * address fields in their order, then the curated path, then the path the
 * record's provider and slug imply (see the header). The same rule as the
 * server's `pieceAddress` (functions/src/lib/cms/piece-address.js).
 *
 * A list read with `.find` rather than a chain of `||` feeding a ternary:
 * that chain is the one expression `qlty:boolean-logic` objects to, and it
 * was flagged on the Social Hub's copy in #623 while the Linkie copy carried
 * the identical defect unnoticed.
 */
export function getLiveUrl(item) {
  if (!item) return '';
  const candidates = [
    ...LIVE_URL_FIELDS.map((field) => storedAddress(item[field])),
    curatedUrl(item.curatedSubpagePath),
    curatedUrl(sitePublicPath(item)),
  ];
  return candidates.find(Boolean) || '';
}

/**
 * Whether a record holds anything an address could come from: one of the
 * four address fields filled in, a curated path, or a provider and a slug.
 * `getLiveUrl` can still answer '' for such a record, when what it holds is
 * not a web address.
 *
 * Live Pages decides what to list with this, not with `getLiveUrl` (#1976).
 * Before #1976 a record with anything in those places had an answer and was
 * listed. A live page whose stored address is not a web address is still a
 * page a visitor can open, so it must stay on the list, where it can be seen
 * and archived; its row says it has no web address. A record with nothing in
 * any of those places was never listed and still is not.
 */
export function hasAnyAddressValue(item) {
  if (!item) return false;
  const stored = [...LIVE_URL_FIELDS, 'curatedSubpagePath'].some((field) => Boolean(item[field]));
  return stored || Boolean(getContentPublicPath(item));
}
