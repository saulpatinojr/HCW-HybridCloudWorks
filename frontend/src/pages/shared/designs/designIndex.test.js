// @vitest-environment node
/**
 * The Designs page's list: each provider's built-in designs and its
 * published ones, read the way that provider's own page reads them. Every
 * design here is made up.
 */
import { describe, expect, it } from 'vitest';
import { BLUEPRINTS_BY_PROVIDER } from '@/data/blueprintCatalogue';
import { PROVIDER_IDS } from '@/lib/providerRegistry';
import {
  galleryBlueprints,
  providerBlueprints,
  vmwareDesignItems,
} from '@/pages/shared/architecture/blueprintModel';
import { GALLERY_PAGES } from '@/pages/shared/architecture/galleryPages';
import {
  OLDER_COLLECTION_PROVIDERS,
  allDesigns,
  builtInDesigns,
  oncePerAddress,
  categoriesOf,
  designsByProvider,
  needsOlderCollection,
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

// Published designs as the content API answers them.
const AWS_DOC = { cloudProvider: 'aws', slug: 'published-aws', title: 'Published AWS design' };
const GCP_DOC = {
  'Cloud Provider': 'gcp',
  Slug: 'published-gcp',
  Title: 'Published Google Cloud design',
  Category: 'A kind the page does not have',
};
const FINOPS_DOC = { cloudProvider: 'finops', Slug: 'published-finops', title: 'Published FinOps' };
const VMWARE_DOC = {
  cloudProvider: 'VMware',
  Slug: 'published-vmware',
  title: 'Published VMware design',
  complexity: 'High',
};
const NO_PROVIDER_DOC = { slug: 'published-unfiled', title: 'Published, names no provider' };

describe('builtInDesigns', () => {
  it('is the list the provider’s own page keeps', () => {
    for (const provider of PROVIDER_IDS) {
      expect(builtInDesigns(provider)).toEqual(BLUEPRINTS_BY_PROVIDER[provider] || []);
    }
  });
});

describe('publishedDesigns reads each provider the way its own page does', () => {
  it('AWS and Azure: the page’s own function', () => {
    const current = [AWS_DOC, GCP_DOC, VMWARE_DOC];
    expect(publishedDesigns('aws', { current })).toEqual(providerBlueprints(current, 'aws'));
    expect(publishedDesigns('aws', { current })).toHaveLength(1);
  });

  it('AWS and Azure: the older collection when the current one has nothing for that provider', () => {
    const older = [{ cloudProvider: 'azure', slug: 'older-azure', title: 'Older Azure design' }];
    // The current collection has an AWS design and no Azure one.
    const docs = { current: [AWS_DOC], older };
    expect(publishedDesigns('azure', docs)).toEqual(providerBlueprints(older, 'azure'));
    expect(publishedDesigns('azure', docs).map((d) => d.slug)).toEqual(['older-azure']);
    // AWS has a current design, so its older ones are not read in.
    expect(publishedDesigns('aws', docs).map((d) => d.slug)).toEqual(['published-aws']);
    expect(OLDER_COLLECTION_PROVIDERS).toEqual(['aws', 'azure']);
  });

  it('Google Cloud and FinOps: the gallery’s function, with the page’s own kinds', () => {
    const current = [AWS_DOC, GCP_DOC, FINOPS_DOC];
    for (const provider of ['gcp', 'finops']) {
      expect(publishedDesigns(provider, { current })).toEqual(
        galleryBlueprints(current, provider, GALLERY_PAGES[provider])
      );
    }
    const [gcp] = publishedDesigns('gcp', { current });
    // A design that has only `Slug` keeps its address, a kind the page does
    // not have becomes the page's first, and the level is the gallery's.
    expect(gcp).toMatchObject({
      slug: 'published-gcp',
      title: 'Published Google Cloud design',
      category: GALLERY_PAGES.gcp.categories[0],
      level: 'Production',
    });
    expect(publishedDesigns('finops', { current })[0].slug).toBe('published-finops');
  });

  it('Google Cloud and FinOps never read the older collection, as their pages do not', () => {
    const older = [{ cloudProvider: 'gcp', slug: 'older-gcp', title: 'Older' }];
    expect(publishedDesigns('gcp', { current: [], older })).toEqual([]);
  });

  it('VMware: the page’s own function, with its complexity as the level', () => {
    const current = [AWS_DOC, VMWARE_DOC, NO_PROVIDER_DOC];
    const items = vmwareDesignItems(current);
    expect(publishedDesigns('vmware', { current })).toEqual(
      items.map((item) => ({ ...item, level: item.complexity }))
    );
    expect(publishedDesigns('vmware', { current })).toEqual([
      expect.objectContaining({
        slug: 'published-vmware',
        level: 'High',
        category: 'Architecture',
      }),
    ]);
  });

  it('a design that names no provider stays on the four pages that show it, and is not here', () => {
    const current = [NO_PROVIDER_DOC];
    // The pages' own functions still return it, so the pages are unchanged.
    expect(providerBlueprints(current, 'aws').map((d) => d.slug)).toEqual(['published-unfiled']);
    expect(providerBlueprints(current, 'azure').map((d) => d.slug)).toEqual(['published-unfiled']);
    for (const provider of ['gcp', 'finops']) {
      expect(
        galleryBlueprints(current, provider, GALLERY_PAGES[provider]).map((d) => d.slug)
      ).toEqual(['published-unfiled']);
    }
    // On this page it would stand under four providers, so it is left out.
    for (const provider of PROVIDER_IDS) {
      expect(publishedDesigns(provider, { current }), provider).toEqual([]);
    }
    expect(allDesigns({ current }, {})).toEqual([]);
  });

  it('reads the collection the page reads, even when what fills it names no provider', () => {
    // The AWS page shows the unfiled current design and so never reads the
    // older collection; this page follows it and does not bring the older
    // AWS design in.
    const older = [{ cloudProvider: 'aws', slug: 'older-aws', title: 'Older AWS design' }];
    expect(publishedDesigns('aws', { current: [NO_PROVIDER_DOC], older })).toEqual([]);
  });

  it('a provider with no designs page has no published design', () => {
    expect(publishedDesigns('github', { current: [AWS_DOC, NO_PROVIDER_DOC] })).toEqual([]);
    expect(publishedDesigns('aws')).toEqual([]);
  });
});

describe('needsOlderCollection', () => {
  it('is true when AWS or Azure has nothing in the current collection', () => {
    expect(needsOlderCollection([])).toBe(true);
    expect(needsOlderCollection([AWS_DOC])).toBe(true);
    expect(needsOlderCollection([GCP_DOC, VMWARE_DOC])).toBe(true);
  });

  it('is false once each of them has a design there', () => {
    const azure = { cloudProvider: 'azure', slug: 'published-azure', title: 'Published Azure' };
    expect(needsOlderCollection([AWS_DOC, azure])).toBe(false);
    // One that names no provider counts for both, as on their pages.
    expect(needsOlderCollection([NO_PROVIDER_DOC])).toBe(false);
  });
});

describe('allDesigns', () => {
  it('puts each provider’s published designs before its built-in ones, providers in the site’s order', () => {
    const designs = allDesigns({ current: [AWS_DOC, GCP_DOC, VMWARE_DOC] }, BUILT_IN);
    expect(designs.map((design) => `${design.provider}/${design.slug}`)).toEqual([
      'azure/example-azure',
      'azure/example-azure-two',
      'aws/published-aws',
      'aws/example-aws',
      'gcp/published-gcp',
      'vmware/published-vmware',
    ]);
  });

  it('shows a design that is both published and built in once, as the published one', () => {
    const copy = { cloudProvider: 'aws', slug: 'example-aws', title: 'Published copy' };
    const azure = { cloudProvider: 'azure', slug: 'a', title: 'A' };
    const designs = allDesigns({ current: [copy, azure] }, BUILT_IN);
    expect(designs.filter((design) => design.slug === 'example-aws')).toEqual([
      expect.objectContaining({ provider: 'aws', title: 'Published copy' }),
    ]);
  });

  it('matches by address within a provider only: two providers may each have the slug', () => {
    const both = {
      aws: [{ slug: 'shared-name', title: 'The AWS one' }],
      gcp: [{ slug: 'shared-name', title: 'The Google Cloud one' }],
    };
    expect(allDesigns({}, both).map((design) => design.title)).toEqual([
      'The AWS one',
      'The Google Cloud one',
    ]);
  });

  it('keeps a published design that has no address, as a card with no link', () => {
    const noSlug = { cloudProvider: 'aws', title: 'Published without an address' };
    const designs = allDesigns({ current: [noSlug] }, { aws: [] });
    expect(designs).toEqual([
      expect.objectContaining({ provider: 'aws', title: 'Published without an address' }),
    ]);
    expect(designs[0].slug).toBeFalsy();
  });

  it('with nothing published is every built-in design', () => {
    const total = Object.values(BLUEPRINTS_BY_PROVIDER).reduce((sum, list) => sum + list.length, 0);
    expect(allDesigns()).toHaveLength(total);
    expect(total).toBeGreaterThan(0);
  });
});

describe('oncePerAddress', () => {
  it('keeps the first design for an address, and every design that has none', () => {
    const designs = [
      { slug: 'a', title: 'First' },
      { title: 'No address' },
      { slug: 'a', title: 'Second' },
      { title: 'No address' },
      { slug: 'b', title: 'Other' },
    ];
    expect(oncePerAddress(designs).map((design) => design.title)).toEqual([
      'First',
      'No address',
      'No address',
      'Other',
    ]);
  });
});

describe('designsByProvider', () => {
  it('gives each provider that has a design its group, and none to one that has not', () => {
    const groups = designsByProvider(allDesigns({}, BUILT_IN));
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
    expect(categoriesOf(allDesigns({}, BUILT_IN))).toEqual(['Networking', 'Security']);
    expect(categoriesOf([{ title: 'No category' }])).toEqual([]);
  });
});
