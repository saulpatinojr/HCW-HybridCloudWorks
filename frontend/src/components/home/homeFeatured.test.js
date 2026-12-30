/**
 * Which items the home page features, and how a chosen item is found
 * (homeFeatured.js). The server keeps the sections and their bounds in
 * functions/src/lib/public-read-rules.js; the first test fails when this
 * build's copy differs.
 */
import { describe, expect, it } from 'vitest';
import {
  HOME_FEATURED_SECTIONS as SERVER_SECTIONS,
  PROVIDER_ALIASES,
} from '../../../../functions/src/lib/public-read-rules.js';
import { BLUEPRINTS_BY_PROVIDER } from '@/data/blueprintCatalogue';
import { DRAWN_DESIGNS, designDiagram } from '@/data/designDiagrams';
import { linkHasContent } from '@/data/sectionContent';
import { assessmentTools, toolsIndex } from '@/data/tools/toolsIndex';
import { routes } from '@/lib/routeFactory';
import {
  DEFAULT_HOME_FEATURED,
  DEFAULT_HOME_ITEMS,
  HOME_FEATURED_CHOICES,
  HOME_FEATURED_SECTIONS,
  HOME_FEATURED_SECTION_NAMES,
  featuredItems,
  homeFeaturedItems,
  readHomeFeatured,
} from './homeFeatured';

const AZURE = { provider: 'azure', slug: 'secure-2-tier-azure' };
const FINOPS = { provider: 'finops', slug: 'chargeback-allocation' };
const keysOf = (items) => items.map((item) => item.key);

describe('the sections, held to the server’s list', () => {
  it('has the same sections, bounds and reference fields as the server', () => {
    expect(HOME_FEATURED_SECTIONS).toEqual(SERVER_SECTIONS);
    expect(HOME_FEATURED_SECTION_NAMES).toEqual(Object.keys(SERVER_SECTIONS));
  });

  it('can offer a design of every provider the server would take', () => {
    for (const provider of Object.keys(BLUEPRINTS_BY_PROVIDER)) {
      expect(Object.hasOwn(PROVIDER_ALIASES, provider), provider).toBe(true);
    }
  });
});

describe('the default list', () => {
  it('features designs from at least three providers, each with designs of its own to open', () => {
    const providers = new Set(DEFAULT_HOME_FEATURED.designs.map((ref) => ref.provider));
    expect(providers.size).toBeGreaterThanOrEqual(3);
    for (const provider of providers) {
      expect(linkHasContent(routes.architectureDesigns(provider)), provider).toBe(true);
    }
  });

  it('names only items that exist, so every one of them is shown, and fills each section', () => {
    expect(keysOf(DEFAULT_HOME_ITEMS.designs)).toEqual(
      DEFAULT_HOME_FEATURED.designs.map((ref) => `${ref.provider}/${ref.slug}`)
    );
    expect(DEFAULT_HOME_ITEMS.designs).toHaveLength(HOME_FEATURED_SECTIONS.designs.max);
    expect(keysOf(DEFAULT_HOME_ITEMS.tools)).toEqual(assessmentTools.map((tool) => tool.id));
  });

  it('takes every word of a card from the item’s own row, and adds none', () => {
    for (const item of DEFAULT_HOME_ITEMS.designs) {
      const row = BLUEPRINTS_BY_PROVIDER[item.provider].find((entry) => entry.slug === item.slug);
      expect(item.title).toBe(row.title);
      expect(item.description).toBe(row.description);
      expect(item.to).toBe(`/${item.provider}/architecture-designs/${item.slug}`);
    }
    for (const item of DEFAULT_HOME_ITEMS.tools) {
      expect(item).toMatchObject(assessmentTools.find((tool) => tool.id === item.id));
    }
  });

  it('shows two designs with different names beside each other', () => {
    const titles = DEFAULT_HOME_ITEMS.designs.map((item) => item.title);
    expect(new Set(titles).size).toBe(titles.length);
  });

  it('never holds the Landing Zone Builder, which opens the page', () => {
    expect(keysOf(DEFAULT_HOME_ITEMS.tools)).not.toContain('landing-zone');
    expect(keysOf(HOME_FEATURED_CHOICES.tools)).not.toContain('landing-zone');
    expect(toolsIndex.some((tool) => tool.id === 'landing-zone')).toBe(true);
  });
});

describe('a design’s picture', () => {
  it('is its plan for an Azure design that has one, and its own diagram otherwise', () => {
    const [azure, aws] = featuredItems('designs', [
      AZURE,
      { provider: 'aws', slug: 'serverless-api' },
    ]);
    expect(azure.picture).toEqual({ plan: true });
    const diagram = designDiagram('aws', 'serverless-api');
    expect(aws.picture).toEqual({
      src: diagram.picture,
      width: diagram.width,
      height: diagram.height,
    });
  });

  it('knows the same drawn designs as the diagram data, each with that diagram’s own picture and size', () => {
    // data/designDiagrams/designDiagrams.test.js holds each picture to a file the site serves.
    for (const { provider, slug } of DRAWN_DESIGNS) {
      const [item] = featuredItems('designs', [{ provider, slug }]);
      expect(item.key, `${provider}/${slug}`).toBe(`${provider}/${slug}`);
      if (item.picture.plan) continue;
      const { picture, width, height } = designDiagram(provider, slug);
      expect(item.picture).toEqual({ src: picture, width, height });
    }
  });
});

describe('the items shown for a choice', () => {
  it('shows the chosen designs first, in order, and fills the three cards from the default', () => {
    expect(keysOf(featuredItems('designs', [FINOPS, AZURE]))).toEqual([
      'finops/chargeback-allocation',
      'azure/secure-2-tier-azure',
      'azure/enterprise-hub-spoke-landing-zone',
    ]);
  });

  it('does not show a default design twice when it is also chosen', () => {
    const [, aws] = DEFAULT_HOME_FEATURED.designs;
    expect(keysOf(featuredItems('designs', [aws]))).toEqual([
      'aws/global-load-balancing',
      'azure/enterprise-hub-spoke-landing-zone',
      'gcp/bigquery-data-lake',
    ]);
  });

  it('shows the chosen tools alone, in order, without filling the row', () => {
    const [first, second] = assessmentTools;
    expect(keysOf(featuredItems('tools', [{ id: second.id }, { id: first.id }]))).toEqual([
      second.id,
      first.id,
    ]);
  });

  it.each([
    ['a design that is not in the list', [{ provider: 'azure', slug: 'no-such-design' }]],
    ['a provider with no designs', [{ provider: 'docker', slug: 'secure-2-tier-azure' }]],
    ['a provider that is an inherited name', [{ provider: 'constructor', slug: 'find' }]],
  ])('leaves out %s and shows the default', (_label, refs) => {
    expect(featuredItems('designs', refs)).toEqual(DEFAULT_HOME_ITEMS.designs);
  });

  it('leaves out a tool that is not listed (one held back, or the Builder) and keeps the rest', () => {
    const [first] = assessmentTools;
    const refs = [{ id: 'no-such-tool' }, { id: 'landing-zone' }, { id: first.id }];
    expect(keysOf(featuredItems('tools', refs))).toEqual([first.id]);
    expect(featuredItems('tools', [{ id: 'no-such-tool' }])).toEqual(DEFAULT_HOME_ITEMS.tools);
  });

  it('shows an item named twice once', () => {
    expect(keysOf(featuredItems('designs', [AZURE, AZURE, FINOPS]))).toEqual([
      'azure/secure-2-tier-azure',
      'finops/chargeback-allocation',
      'azure/enterprise-hub-spoke-landing-zone',
    ]);
  });

  it('shows no more than a section holds', () => {
    const many = BLUEPRINTS_BY_PROVIDER.gcp.map(({ slug }) => ({ provider: 'gcp', slug }));
    expect(many.length).toBeGreaterThan(HOME_FEATURED_SECTIONS.designs.max);
    expect(featuredItems('designs', many)).toHaveLength(HOME_FEATURED_SECTIONS.designs.max);
  });

  it('with nothing chosen is the default, for every section', () => {
    expect(homeFeaturedItems()).toEqual(DEFAULT_HOME_ITEMS);
    expect(homeFeaturedItems({ designs: [], tools: [] })).toEqual(DEFAULT_HOME_ITEMS);
  });
});

describe('reading the server’s answer', () => {
  it('keeps the named fields of well-formed references and nothing else', () => {
    expect(
      readHomeFeatured({
        designs: [{ ...AZURE, title: 'Example' }, { provider: 'azure' }, 'azure/x', null],
        tools: [{ id: 'example-tool', path: 'https://example.com' }, { id: 5 }],
        heading: 'Example',
      })
    ).toEqual({ designs: [AZURE], tools: [{ id: 'example-tool' }] });
  });

  it.each([[null], [undefined], ['<!doctype html>'], [[]], [{ designs: 'azure', tools: {} }]])(
    'reads %j as nothing chosen',
    (body) => {
      expect(readHomeFeatured(body)).toEqual({ designs: [], tools: [] });
    }
  );
});

describe('what the admin field can offer', () => {
  it('offers every design that has a picture, by provider, and every assessment tool', () => {
    expect(keysOf(HOME_FEATURED_CHOICES.designs).sort()).toEqual(
      DRAWN_DESIGNS.map(({ provider, slug }) => `${provider}/${slug}`).sort()
    );
    expect(keysOf(HOME_FEATURED_CHOICES.tools)).toEqual(assessmentTools.map((tool) => tool.id));
    for (const choice of HOME_FEATURED_CHOICES.designs) {
      expect(keysOf(featuredItems('designs', [choice.ref]))[0]).toBe(choice.key);
      expect(choice.group).not.toBe('');
    }
  });
});
