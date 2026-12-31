/**
 * former-addresses.js: the addresses a published piece used to have, kept on
 * the piece so that the site can send an old link to the page's new address
 * (ADR 0063).
 *
 * WHERE THE LIST IS. `formerAddresses` on the content document, newest first,
 * at most MAX_FORMER_ADDRESSES:
 *
 *   [{ path: '/azure/blog/old-name', until: '2026-12-30T12:00:00.000Z' }]
 *
 * `path` is a path on this site and never a whole web address. `until` is
 * when the piece left it; two pieces that both once had one address are told
 * apart by it.
 *
 * WHO WRITES IT. The server only, in the same write that moves the piece: the
 * Slug control and the publish step (publish-republish.js,
 * publish-pipeline.js), and a save that changes the provider or the publish
 * target of a piece that has been live (former-addresses-save.js). The field
 * is on FORBIDDEN_CONTENT_UPDATE_KEYS, so no save, create or agent key can
 * send one.
 *
 * WHO READS IT. The content manifest route (public-content-manifest.js), for
 * the nightly job that writes the redirects the website is built with
 * (scripts/lib/content-manifest-redirects.mjs). That job runs each value through
 * `cleanFormerAddresses` again, so a path of another shape goes nowhere.
 */
import { isPublicDocument } from '../public-reads.js';
import { PROVIDER_TOKENS, SECTION_BY_KIND, SITE_ORIGIN, pieceAddress, sitePath } from './piece-address.js';

/** How many former addresses one piece keeps; the oldest drop off. */
export const MAX_FORMER_ADDRESSES = 10;

/** The sections a piece can live under, and the two older ones the site still serves pieces at (App.jsx). */
const SECTIONS = ['blog', ...Object.values(SECTION_BY_KIND), 'news', 'coder-corner'];

/**
 * `/<provider>/<section>/<name>`, and nothing else: no host, no second slash
 * in a row, no dot, no query. Capitals are allowed in the name because the
 * oldest addresses had them.
 */
const FORMER_PATH = new RegExp(
  `^/(?:${PROVIDER_TOKENS.map(([key]) => key).join('|')})/(?:${SECTIONS.join('|')})/[A-Za-z0-9-]{1,200}$`
);

/** Whether a value is a path a piece could have had. */
export const isPiecePath = (path) => typeof path === 'string' && FORMER_PATH.test(path);

/** When an address was left, as a time that sorts; '' for anything that is not one. */
const untilOf = (value) =>
  typeof value === 'string' && !Number.isNaN(Date.parse(value)) ? new Date(value).toISOString() : '';

/** A stored list as it may be used: known shape only, one row for each path, newest first, bounded. */
export function cleanFormerAddresses(value) {
  const byPath = new Map();
  for (const row of Array.isArray(value) ? value : []) {
    if (!isPiecePath(row?.path)) continue;
    const until = untilOf(row.until);
    if (!byPath.has(row.path) || byPath.get(row.path) < until) byPath.set(row.path, until);
  }
  return [...byPath]
    .map(([path, until]) => ({ path, until }))
    .sort((a, b) => b.until.localeCompare(a.until))
    .slice(0, MAX_FORMER_ADDRESSES);
}

/** The path of the address a piece's stored fields give, when it is on this site; '' otherwise. */
function storedPath(doc) {
  const address = pieceAddress(doc);
  if (!address.startsWith(`${SITE_ORIGIN}/`)) return '';
  return new URL(address).pathname.replace(/\/+$/, '');
}

/** Whether a visitor may ever have been given this piece's address. */
const hasBeenLive = (doc) => isPublicDocument(doc) || Boolean(doc.curatedSubpagePath);

/**
 * What a write that moves a piece adds to it: `{ formerAddresses }`, or `{}`
 * when the piece has not moved or has never been live.
 *
 * The page is built at the path its provider, kind and slug give
 * (`sitePath`), so that is what "moved" means. The stored address can lag
 * behind it: a save that changes the provider moves the page and leaves the
 * stored address, and a later slug change keeps the stored address's
 * provider. Links are copied from the stored address, so every stored one
 * that is not where the page now is goes on the list too.
 *
 * @param {object} before the piece as it was read
 * @param {object} update the fields the write sets
 * @param {string} nowIso
 */
export function formerAddressUpdate(before, update, nowIso) {
  if (!hasBeenLive(before)) return {};
  const after = { ...before, ...update };
  const home = sitePath(after);
  if (!home || home === sitePath(before)) return {};
  const left = [sitePath(before), storedPath(before), storedPath(after)].map((path) => ({ path, until: nowIso }));
  const kept = Array.isArray(before.formerAddresses) ? before.formerAddresses : [];
  return {
    formerAddresses: cleanFormerAddresses([...left, ...kept].filter((row) => row?.path !== home)),
  };
}
