/**
 * `addonRelatedLinks` turns a catalogue row into the links its tool page
 * draws: the row's own resources, then its hubs, then its published
 * articles. It writes no label of its own and leaves out an article the
 * site has no page for.
 */
import { describe, expect, it } from 'vitest';
import { articlePath } from '@/data/labs/catalogue';
import { PROVIDER_LABELS } from '@/lib/providerRegistry';
import { addons } from './catalogue';
import { addonArticlePath, addonRelatedLinks } from './related';

/** A made-up row, so no real article is tied to a tool by a test. */
const ROW = Object.freeze({
  id: 'example-tool',
  providers: ['azure', 'aws'],
  resources: [{ label: 'Example guide', url: 'https://docs.example.com/guide/' }],
  articleSlugs: [
    { provider: 'azure', slug: 'example-one', title: 'Example one' },
    { provider: 'aws', slug: 'example-two', title: 'Example two' },
  ],
});

describe('addonRelatedLinks', () => {
  it('lists resources, then hubs, then published articles, in the row’s order', () => {
    const published = new Set(['/azure/blog/example-one', '/aws/blog/example-two']);
    expect(addonRelatedLinks(ROW, published)).toEqual([
      { label: 'Example guide', url: 'https://docs.example.com/guide/' },
      { label: 'Azure', url: '/azure' },
      { label: 'AWS', url: '/aws' },
      { label: 'Example one', url: '/azure/blog/example-one' },
      { label: 'Example two', url: '/aws/blog/example-two' },
    ]);
  });

  it('leaves out an article the site has no page for', () => {
    const links = addonRelatedLinks(ROW, new Set(['/aws/blog/example-two']));
    expect(links.map((link) => link.label)).toEqual([
      'Example guide',
      'Azure',
      'AWS',
      'Example two',
    ]);
  });

  it('gives an empty list for a row with nothing to link', () => {
    expect(addonRelatedLinks({ providers: [], resources: [], articleSlugs: [] })).toEqual([]);
  });

  it('names each hub as the provider list does, and writes no label of its own', () => {
    for (const addon of addons) {
      const labels = addonRelatedLinks(addon).map((link) => link.label);
      const known = [
        ...addon.resources.map((entry) => entry.label),
        ...addon.providers.map((provider) => PROVIDER_LABELS[provider]),
        ...addon.articleSlugs.map((entry) => entry.title),
      ];
      expect(labels).toEqual(known);
    }
  });

  it('gives no two links of a real row the same address', () => {
    for (const addon of addons) {
      const urls = addonRelatedLinks(addon).map((link) => link.url);
      expect(new Set(urls).size, `${addon.id} repeats an address`).toBe(urls.length);
    }
  });

  it('writes an article’s address as the labs catalogue does', () => {
    for (const entry of [...ROW.articleSlugs, { provider: 'azure', slug: 'a b/c' }]) {
      expect(addonArticlePath(entry)).toBe(articlePath(entry));
    }
  });
});
