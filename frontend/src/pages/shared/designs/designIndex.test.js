// @vitest-environment node
/**
 * The Designs page's list: the built-in designs and the published ones as one
 * list, by provider. Every design here is made up.
 */
import { describe, expect, it } from 'vitest';
import { BLUEPRINTS_BY_PROVIDER } from '@/data/blueprintCatalogue';
import { PROVIDER_IDS } from '@/lib/providerRegistry';
import {
  allDesigns,
  builtInDesigns,
  categoriesOf,
  designsByProvider,
  publishedDesigns,
} from './designIndex';

const BUILT_IN = {
  aws: [{ slug: 'example-aws', title: 'Example AWS design', category: 'Networking' }],
  azure: [
    { slug: 'example-azure', title: 'Example Azure design', category: 'Networking' },
    { slug: 'example-azure-two', title: 'Second Azure design', category: 'Security' },
  ],
  vmware: [],
};

describe('builtInDesigns', () => {
  it('is every design the provider pages keep, each with its provider', () => {
    const total = Object.values(BLUEPRINTS_BY_PROVIDER).reduce((sum, list) => sum + list.length, 0);
    const designs = builtInDesigns();
    expect(designs).toHaveLength(total);
    expect(total).toBeGreaterThan(0);
    for (const design of designs) {
      expect(BLUEPRINTS_BY_PROVIDER[design.provider]).toContainEqual(
        expect.objectContaining({ slug: design.slug, title: design.title })
      );
    }
  });
});

describe('publishedDesigns', () => {
  it('keeps a design that names a provider the site serves and has a slug', () => {
    const [design] = publishedDesigns([
      { 'Cloud Provider': 'Microsoft Azure', slug: 'published-one', title: 'Published one' },
    ]);
    expect(design).toMatchObject({
      provider: 'azure',
      slug: 'published-one',
      title: 'Published one',
    });
  });

  it('leaves out one with no slug, no provider, or a provider the site does not serve', () => {
    expect(
      publishedDesigns([
        { cloudProvider: 'azure', title: 'No slug' },
        { slug: 'no-provider', title: 'No provider' },
        { cloudProvider: 'Example Cloud', slug: 'unknown', title: 'Unknown provider' },
      ])
    ).toEqual([]);
    expect(publishedDesigns(null)).toEqual([]);
  });
});

describe('allDesigns', () => {
  it('puts published designs before built-in ones and providers in the site’s order', () => {
    const designs = allDesigns(
      [{ cloudProvider: 'aws', slug: 'published-aws', title: 'Published AWS design' }],
      BUILT_IN
    );
    expect(designs.map((design) => `${design.provider}/${design.slug}`)).toEqual([
      'azure/example-azure',
      'azure/example-azure-two',
      'aws/published-aws',
      'aws/example-aws',
    ]);
  });

  it('shows a design that is both published and built in once', () => {
    const designs = allDesigns(
      [{ cloudProvider: 'aws', slug: 'example-aws', title: 'Published copy' }],
      BUILT_IN
    );
    expect(designs.filter((design) => design.slug === 'example-aws')).toHaveLength(1);
  });
});

describe('designsByProvider', () => {
  it('gives each provider that has a design its group, and none to one that has not', () => {
    const groups = designsByProvider(allDesigns([], BUILT_IN));
    expect(groups.map((group) => [group.provider, group.label, group.designs.length])).toEqual([
      ['azure', 'Azure', 2],
      ['aws', 'AWS', 1],
    ]);
  });

  it('follows the one provider order for the designs the site has today', () => {
    const order = designsByProvider(allDesigns()).map((group) => group.provider);
    expect(order).toEqual(PROVIDER_IDS.filter((provider) => order.includes(provider)));
  });
});

describe('categoriesOf', () => {
  it('names each category once, in the order it first appears', () => {
    expect(categoriesOf(allDesigns([], BUILT_IN))).toEqual(['Networking', 'Security']);
    expect(categoriesOf([{ title: 'No category' }])).toEqual([]);
  });
});
