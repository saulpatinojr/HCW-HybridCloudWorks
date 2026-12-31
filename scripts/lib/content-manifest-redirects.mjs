/**
 * The redirects of the content manifest (build-content-manifest.mjs): from
 * each address a published piece used to have to the page it has now
 * (ADR 0063). frontend/scripts/former-address-routes.mjs turns them into
 * HTTP 301 rules when the site is built.
 */
import { cleanFormerAddresses, isPiecePath } from '../../functions/src/lib/cms/former-addresses.js';

/** The section of the site the build puts each type's page in; an article's is `blog`. */
const BUILT_SECTIONS = new Map([
  ['architecture', 'architecture-designs'],
  ['interview', 'interviews'],
]);
const builtSection = (type) => BUILT_SECTIONS.get(String(type || '').toLowerCase()) ?? 'blog';

/**
 * A former address, and the same one under the section the page is built in.
 * A framework is stored at `/azure/frameworks/<name>` while its page is built
 * at `/azure/blog/<name>`, and both were public.
 */
function bothSpellings(path, section) {
  const [, provider, , name] = path.split('/');
  return [path, `/${provider}/${section}/${name}`];
}

/** Every former address of one piece with the page it should lead to, or none when the piece has no page. */
function pieceMoves(piece, routes) {
  const section = builtSection(piece?.type);
  const to = routes.find((route) => isPiecePath(route) && route.endsWith(`/${section}/${piece?.slug}`));
  if (!to) return [];
  return cleanFormerAddresses(piece.formerAddresses).flatMap(({ path, until }) =>
    bothSpellings(path, section).map((from) => ({ from, to, until }))
  );
}

/**
 * Put `redirects` on a manifest, newest first; a manifest with none is left
 * without the key.
 *
 *  - `to` is always a page in the manifest, so a chain (A to B to C) goes
 *    straight to C and no redirect can lead to a missing page.
 *  - `from` is never a page in the manifest: an address a live piece has now
 *    belongs to that piece. With the line above, that also rules out a loop.
 *    Capitals are ignored in this check, so `/azure/blog/A` never redirects
 *    to `/azure/blog/a`: the host may read the two as one address.
 *  - Two pieces that both once had an address: the later one to leave it wins.
 *
 * @param {object} manifest what `buildManifest` answered
 * @param {object[]} moved the route's `moved` list
 */
export function withRedirects(manifest, moved = []) {
  const taken = new Set(manifest.routes.map((route) => route.toLowerCase()));
  const moves = moved
    .flatMap((piece) => pieceMoves(piece, manifest.routes))
    .filter(({ from }) => !taken.has(from.toLowerCase()))
    .sort((a, b) => b.until.localeCompare(a.until) || a.from.localeCompare(b.from));
  const kept = new Map();
  for (const { from, to } of moves) {
    if (!kept.has(from)) kept.set(from, { from, to });
  }
  if (kept.size > 0) manifest.redirects = [...kept.values()];
  return manifest;
}
