/**
 * A section's link appears with its first published piece and goes when the
 * last one does, in the hub menu, the home page's block and the search alike.
 * The published counts are fixed here; sectionContent.test.js checks the real
 * ones.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const counts = vi.hoisted(() => ({ current: {} }));
vi.mock('@/data/publishedRoutes', async (original) => ({
  ...(await original()),
  // As the real one: a provider's own pieces plus those filed under no provider.
  publishedCount: (provider, section) =>
    (counts.current[provider]?.[section] ?? 0) + (counts.current._unattributed?.[section] ?? 0),
}));

/** The three places, read again so each sees the counts set for this test. */
async function offered(published) {
  counts.current = published;
  vi.resetModules();
  const { getHubNavItems } = await import('@/components/shared/siteNavItems');
  const { CAPABILITIES } = await import('@/components/home/CapabilityLinks');
  const { STATIC_SEARCH_ITEMS } = await import('./searchIndex');
  return {
    menu: (provider) => getHubNavItems(provider).map((item) => item.label),
    home: CAPABILITIES.flatMap((capability) => capability.links.map((link) => link.label)),
    homeColumns: CAPABILITIES.map((capability) => capability.title),
    search: STATIC_SEARCH_ITEMS.map((item) => item.path),
  };
}

describe('a link to a section follows what is published in it', () => {
  beforeEach(() => {
    counts.current = {};
  });

  it('leaves Blogs, Frameworks, Podcast and Code out everywhere when nothing is published', async () => {
    const site = await offered({});
    expect(site.menu('aws')).toEqual(['Overview', 'News', 'Architecture', 'Learn']);
    expect(site.menu('github')).toEqual(['Overview', 'News', 'Workflows', 'Learn']);
    expect(site.home).not.toContain('AWS Frameworks');
    for (const path of ['/aws/blog', '/aws/frameworks', '/aws/audio', '/github/code']) {
      expect(site.search, path).not.toContain(path);
    }
  });

  it('brings each link back with the first piece published in its section', async () => {
    const site = await offered({
      aws: { blog: 1, frameworks: 1, audio: 1 },
      github: { code: 1 },
    });
    expect(site.menu('aws')).toEqual([
      'Overview',
      'News',
      'Blogs',
      'Architecture',
      'Podcast',
      'Frameworks',
      'Learn',
    ]);
    expect(site.menu('github')).toEqual(['Overview', 'News', 'Code', 'Workflows', 'Learn']);
    expect(site.home).toContain('AWS Frameworks');
    expect(site.home).not.toContain('Azure Frameworks');
    for (const path of ['/aws/blog', '/aws/frameworks', '/aws/audio', '/github/code']) {
      expect(site.search, path).toContain(path);
    }
    expect(site.search).not.toContain('/azure/frameworks');
  });

  it('offers a section everywhere while a piece is filed under no provider, as the sitemap does', async () => {
    const site = await offered({ _unattributed: { frameworks: 1 } });
    for (const provider of ['aws', 'azure', 'gcp', 'vmware', 'finops']) {
      expect(site.menu(provider), provider).toContain('Frameworks');
    }
  });

  it('keeps Architecture for a provider with built-in designs and not for one without', async () => {
    const site = await offered({});
    expect(site.menu('azure')).toContain('Architecture');
    expect(site.menu('vmware')).not.toContain('Architecture');
    expect(site.home).toContain('Azure Architectures');
  });

  it('never offers a GitHub or FinOps tools page: their tools are planned', async () => {
    const site = await offered({ github: { blog: 5, code: 5 }, finops: { blog: 5 } });
    expect(site.menu('github')).not.toContain('Tools');
    expect(site.search).not.toContain('/github/tools');
    expect(site.search).not.toContain('/finops/tools');
  });

  it('leaves a home-page column out when none of its links is left', async () => {
    const site = await offered({});
    // Terraform Modules and GitHub Workflows are pages of their own, so the
    // third column stays; the first keeps the providers with built-in designs.
    expect(site.homeColumns).toHaveLength(3);
  });

  it('names the home page’s third column for what it holds', async () => {
    const without = await offered({});
    expect(without.homeColumns[2]).toBe('Modules and Workflows');
    const withOne = await offered({ aws: { frameworks: 1 } });
    expect(withOne.homeColumns[2]).toBe('Frameworks and Practices');
  });

  it('judges an address the same with and without a closing slash', async () => {
    counts.current = {};
    vi.resetModules();
    const { linkHasContent } = await import('./sectionContent');
    for (const path of ['/aws/frameworks', '/aws/frameworks/', '/aws/frameworks/#top']) {
      expect(linkHasContent(path), path).toBe(false);
    }
    expect(linkHasContent('/azure/architecture-designs/')).toBe(true);
  });

  it('offers no link to a page that only says its content is coming', async () => {
    const site = await offered({ docker: { blog: 3, code: 3, audio: 3 } });
    expect(site.menu('docker')).toEqual([
      'Overview',
      'News',
      'Blogs',
      'Code',
      'Sandboxes',
      'Learn',
    ]);
    expect(site.search).not.toContain('/docker/tools');
    const { linkHasContent, NOTHING_YET } = await import('./sectionContent');
    expect(NOTHING_YET).toEqual(['/docker/tools']);
    expect(linkHasContent('/docker/tools')).toBe(false);
    expect(site.menu('terraform')).toContain('Tools');
  });
});
