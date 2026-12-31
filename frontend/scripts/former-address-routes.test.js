/**
 * The redirect test of ADR 0063: a live piece changes address on the server,
 * the nightly job lists it, and the built site's host file answers the old
 * address with a 301 to the new one. Then the rules the build adds of its own.
 */
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { formerAddressRoutes, rulesThatFit } from './former-address-routes.mjs';
import { MAX_CONFIG_BYTES, stageConfig } from './stage-swa-config.mjs';
import { withRedirects } from '../../scripts/lib/content-manifest-redirects.mjs';
import { formerAddressUpdate } from '../../functions/src/lib/cms/former-addresses.js';

const OLD = '/azure/blog/old-name';
const NEW = '/azure/blog/new-name';
const rule = (route, redirect) => ({ route, redirect, statusCode: 301 });

/** A build folder with a page at each path, and the committed file with the given rules. */
function site(pages, routes = []) {
  const root = mkdtempSync(join(tmpdir(), 'hcw-former-'));
  const dist = join(root, 'dist');
  for (const page of ['', ...pages]) {
    mkdirSync(join(dist, page), { recursive: true });
    writeFileSync(join(dist, page, 'index.html'), '<p>page</p>');
  }
  const source = join(root, 'staticwebapp.config.json');
  const globalHeaders = { 'Content-Security-Policy': "default-src 'self'; style-src 'self';" };
  writeFileSync(source, JSON.stringify({ globalHeaders, routes }));
  return { source, dist };
}
const stagedRoutes = (paths) =>
  JSON.parse(readFileSync(join(paths.dist, 'staticwebapp.config.json'), 'utf8')).routes;

describe('a published piece that changes address', () => {
  it('answers its old address with a 301 to the new one, from the server write to the host file', () => {
    const before = {
      id: 'example-1',
      type: 'blog',
      contentStatus: 'published',
      cloudProvider: 'Azure',
      slug: 'old-name',
      curatedSubpagePath: OLD,
    };
    const update = { slug: 'new-name', curatedSubpagePath: NEW };
    const after = {
      ...before,
      ...update,
      ...formerAddressUpdate(before, update, '2026-12-30T12:00:00.000Z'),
    };
    const { redirects, routes } = withRedirects({ routes: [NEW] }, [after]);
    expect(routes).toEqual([NEW]);

    const byHand = [rule('/contact', '/about#contact')];
    const paths = site(routes, byHand);
    const result = stageConfig({ source: paths.source, dist: paths.dist, redirects });

    expect(stagedRoutes(paths)).toEqual([...byHand, rule(OLD, NEW)]);
    expect(result.redirects).toEqual({ kept: [rule(OLD, NEW)], dropped: [] });
  });
});

describe('formerAddressRoutes', () => {
  const redirects = [{ from: OLD, to: NEW }];

  it('leaves an old address that is a page of this build alone', () => {
    expect(formerAddressRoutes({ redirects, dist: site([OLD, NEW]).dist })).toEqual([]);
  });

  it('sends nobody to a page this build did not write', () => {
    expect(formerAddressRoutes({ redirects, dist: site([]).dist })).toEqual([]);
  });

  it('lets a rule written by hand win, on either end', () => {
    const paths = site([NEW]);
    expect(
      formerAddressRoutes({ redirects, routes: [rule(OLD, '/azure')], dist: paths.dist })
    ).toEqual([]);
    expect(formerAddressRoutes({ redirects, routes: [rule(NEW, OLD)], dist: paths.dist })).toEqual(
      []
    );
  });

  it.each([
    'https://elsewhere.example/a/b',
    '//elsewhere.example/b',
    '/azure/blog/../x',
    '/a/b/c?d=e',
  ])('refuses %s on either end', (bad) => {
    const paths = site([NEW]);
    expect(formerAddressRoutes({ redirects: [{ from: OLD, to: bad }], dist: paths.dist })).toEqual(
      []
    );
    expect(formerAddressRoutes({ redirects: [{ from: bad, to: NEW }], dist: paths.dist })).toEqual(
      []
    );
  });

  it('answers none for a manifest with no list', () => {
    expect(formerAddressRoutes({ redirects: undefined, dist: site([NEW]).dist })).toEqual([]);
  });
});

describe('the size limit of the host file', () => {
  it('keeps the newest that fit and names the rest', () => {
    expect(rulesThatFit(['a', 'b', 'c'], (rules) => rules.length * 10, 20)).toEqual({
      kept: ['a', 'b'],
      dropped: ['c'],
    });
    expect(rulesThatFit(['a'], () => 21, 20)).toEqual({ kept: [], dropped: ['a'] });
  });

  it('never stops the build for too many redirects', () => {
    const redirects = Array.from({ length: 400 }, (_, i) => ({
      from: `/azure/blog/old-${i}`,
      to: NEW,
    }));
    const paths = site([NEW]);
    const { redirects: result } = stageConfig({
      source: paths.source,
      dist: paths.dist,
      redirects,
    });
    expect(readFileSync(join(paths.dist, 'staticwebapp.config.json')).length).toBeLessThanOrEqual(
      MAX_CONFIG_BYTES
    );
    expect(result.kept.length).toBeGreaterThan(50);
    expect(result.kept.length + result.dropped.length).toBe(400);
    expect(result.kept[0].route).toBe('/azure/blog/old-0');
  });
});
