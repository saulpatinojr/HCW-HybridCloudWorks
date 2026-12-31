/** The manifest's redirects from former addresses (lib/content-manifest-redirects.mjs, ADR 0063). */
import { describe, it, expect } from 'vitest';
import { buildManifest } from './build-content-manifest.mjs';
import { withRedirects } from './lib/content-manifest-redirects.mjs';

const article = (slug, over = {}) => ({ id: `id-${slug}`, slug, cloudProvider: 'azure', type: 'blog', ...over });
const moved = (slug, ...rows) => ({
  slug,
  type: 'blog',
  formerAddresses: rows.map(([path, until = '2026-12-01T00:00:00.000Z']) => ({ path, until })),
});
const redirectsOf = (items, pieces, designs = []) =>
  withRedirects(buildManifest(items, null, [], designs), pieces).redirects;

describe('withRedirects', () => {
  it('sends the old address to the new one', () => {
    expect(redirectsOf([article('new-name')], [moved('new-name', ['/azure/blog/old-name'])])).toEqual([
      { from: '/azure/blog/old-name', to: '/azure/blog/new-name' },
    ]);
  });

  it('sends A and B both straight to C', () => {
    expect(redirectsOf([article('c')], [moved('c', ['/azure/blog/b'], ['/azure/blog/a'])])).toEqual([
      { from: '/azure/blog/a', to: '/azure/blog/c' },
      { from: '/azure/blog/b', to: '/azure/blog/c' },
    ]);
  });

  it('follows a new provider', () => {
    const items = [article('name', { cloudProvider: 'Aws' })];
    expect(redirectsOf(items, [moved('name', ['/azure/blog/name'])])).toEqual([
      { from: '/azure/blog/name', to: '/aws/blog/name' },
    ]);
  });

  it('leaves an address to the live piece that uses it now', () => {
    const items = [article('new-name'), article('old-name')];
    expect(redirectsOf(items, [moved('new-name', ['/azure/blog/old-name'])])).toBeUndefined();
  });

  it('cannot make a loop: two pieces that swapped names keep their own pages', () => {
    const pieces = [moved('a', ['/azure/blog/b']), moved('b', ['/azure/blog/a'])];
    expect(redirectsOf([article('a'), article('b')], pieces)).toBeUndefined();
  });

  it('makes none for a change of capitals only, which the host may read as one address', () => {
    expect(redirectsOf([article('name')], [moved('name', ['/azure/blog/Name'])])).toBeUndefined();
  });

  it('makes none for a piece with no page in the manifest', () => {
    expect(redirectsOf([article('another')], [moved('gone', ['/azure/blog/old-name'])])).toBeUndefined();
  });

  it('gives an address two pieces once had to the one that left it last', () => {
    const pieces = [
      moved('first', ['/azure/blog/shared', '2026-01-01T00:00:00.000Z']),
      moved('second', ['/azure/blog/shared', '2026-06-01T00:00:00.000Z']),
    ];
    expect(redirectsOf([article('first'), article('second')], pieces)).toEqual([
      { from: '/azure/blog/shared', to: '/azure/blog/second' },
    ]);
  });

  it('covers both addresses of a framework: the stored one and the one its page is built at', () => {
    const items = [article('new-name', { type: 'framework' })];
    const piece = { ...moved('new-name', ['/azure/frameworks/old-name']), type: 'framework' };
    expect(redirectsOf(items, [piece])).toEqual([
      { from: '/azure/blog/old-name', to: '/azure/blog/new-name' },
      { from: '/azure/frameworks/old-name', to: '/azure/blog/new-name' },
    ]);
  });

  it('keeps a design under its own section', () => {
    const design = article('new-name', { type: 'architecture' });
    const piece = { ...moved('new-name', ['/azure/architecture-designs/old-name']), type: 'architecture' };
    expect(redirectsOf([], [piece], [design])).toEqual([
      { from: '/azure/architecture-designs/old-name', to: '/azure/architecture-designs/new-name' },
    ]);
  });

  it('drops an address that is not a path of a piece on this site', () => {
    const bad = moved('new-name', ['https://elsewhere.example/x'], ['//elsewhere.example/x'], ['/admin/blog/x']);
    expect(redirectsOf([article('new-name')], [bad])).toBeUndefined();
  });

  it('adds no route, so the sitemap never lists a former address', () => {
    const manifest = withRedirects(buildManifest([article('new-name')]), [moved('new-name', ['/azure/blog/old-name'])]);
    expect(manifest.routes).toEqual(['/azure/blog/new-name']);
  });
});
