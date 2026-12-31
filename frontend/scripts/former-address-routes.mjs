/**
 * Redirect rules from the addresses pieces used to have to the ones they have
 * now, for the staged staticwebapp.config.json (ADR 0063).
 *
 * The list is `redirects` in frontend/data/content-manifest.json, written by
 * the nightly content job. It is checked again here against the pages this
 * build wrote, because only the build knows them all: the manifest does not
 * list the designs that are part of the code. A redirect is dropped when its
 * old address is a page (the page wins), when its new address is not one (no
 * visitor is sent to a missing page), or when the committed file already has
 * a rule for either address (a rule written by hand wins, and no loop can
 * start).
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';

/** `/<provider>/<section>/<name>`: a path on this site, never another host. */
const PIECE_PATH = /^\/[a-z]+\/[a-z-]+\/[A-Za-z0-9-]+$/;

/** Whether the build wrote a page for a path. */
const isBuilt = (dist, path) => existsSync(join(dist, ...path.split('/'), 'index.html'));

/** The 301 rules for a manifest's redirects, in its order (newest first). */
export function formerAddressRoutes({ redirects, routes = [], dist }) {
  const byHand = new Set(routes.map(({ route }) => route));
  const usable = ({ from, to }) =>
    [from, to].every((path) => PIECE_PATH.test(path) && !byHand.has(path)) &&
    !isBuilt(dist, from) &&
    isBuilt(dist, to);
  return (Array.isArray(redirects) ? redirects : [])
    .filter(usable)
    .map(({ from, to }) => ({ route: from, redirect: to, statusCode: 301 }));
}

/**
 * As many of the rules as fit under the host's size limit, the newest kept.
 * `sizeWith(rules)` is the size of the whole file with those rules in it.
 */
export function rulesThatFit(rules, sizeWith, limit) {
  let count = rules.length;
  while (count > 0 && sizeWith(rules.slice(0, count)) > limit) count -= 1;
  return { kept: rules.slice(0, count), dropped: rules.slice(count) };
}
