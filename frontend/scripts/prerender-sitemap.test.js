/**
 * What the sitemap lists (the sitemap is the file of addresses the site hands
 * to search engines, written to dist/sitemap.xml by prerender.mjs).
 *
 * Three rules are held here: a page marked "do not index" is never listed,
 * each page is listed at one address only, and the two legal pages, which
 * are finished files and not built pages, are listed too.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  FIXED_SITEMAP_ROUTES,
  NOT_IN_SITEMAP,
  isLeftOutOfSitemap,
  sitemapEntries,
} from './prerender-routes.mjs';
import { injectIntoTemplate } from './prerender-html.mjs';
import { routes } from './prerender-entry.jsx';
import config from '../staticwebapp.config.json';

const frontend = join(dirname(fileURLToPath(import.meta.url)), '..');
// Every file this test reads, each path written out whole. A guard in
// scripts/ci-filters.test.mjs works out which files a test reads, so that
// a change to one of them runs this test in CI; it can follow a path made
// of fixed pieces, and not one built from a variable.
const FOOTER = readFileSync(join(frontend, 'src', 'components', 'shared', 'Footer.jsx'), 'utf8');
const LEGAL_PAGES = {
  '/privacy-policy': () => readFileSync(join(frontend, 'public', 'privacy-policy.html'), 'utf8'),
  '/terms-of-service': () =>
    readFileSync(join(frontend, 'public', 'terms-of-service.html'), 'utf8'),
};
const PAGES_LEFT_OUT = {
  'src/pages/ComingSoonPage.jsx': readFileSync(
    join(frontend, 'src', 'pages', 'ComingSoonPage.jsx'),
    'utf8'
  ),
  'src/pages/submissions/BlogSubmissionPage.jsx': readFileSync(
    join(frontend, 'src', 'pages', 'submissions', 'BlogSubmissionPage.jsx'),
    'utf8'
  ),
  'src/pages/submissions/FrameworkSubmissionPage.jsx': readFileSync(
    join(frontend, 'src', 'pages', 'submissions', 'FrameworkSubmissionPage.jsx'),
    'utf8'
  ),
  'src/pages/submissions/ArchitectureSubmissionPage.jsx': readFileSync(
    join(frontend, 'src', 'pages', 'submissions', 'ArchitectureSubmissionPage.jsx'),
    'utf8'
  ),
  'src/pages/submissions/CoderCornerSubmissionPage.jsx': readFileSync(
    join(frontend, 'src', 'pages', 'submissions', 'CoderCornerSubmissionPage.jsx'),
    'utf8'
  ),
  'src/pages/submissions/RosettaStoneSubmissionPage.jsx': readFileSync(
    join(frontend, 'src', 'pages', 'submissions', 'RosettaStoneSubmissionPage.jsx'),
    'utf8'
  ),
};

describe('isLeftOutOfSitemap', () => {
  it('leaves out the two placeholder tool pages and every /templates page', () => {
    for (const route of [
      '/tools/resources',
      '/tools/decisions',
      '/templates/blog',
      '/templates/framework',
      '/templates/architecture',
      '/templates/coder-corner',
      '/templates/rosetta-stone',
    ]) {
      expect(isLeftOutOfSitemap(route), route).toBe(true);
    }
  });

  it('keeps the working tool pages and everything else', () => {
    for (const route of [
      '/',
      '/tools/landing-zone',
      '/tools/comparison',
      '/tools/migration',
      '/tools/resources-and-more',
      '/azure/blog',
      '/templates',
    ]) {
      expect(isLeftOutOfSitemap(route), route).toBe(false);
    }
  });

  it('names only pages the site really builds', () => {
    // A row for a page that is gone would sit here unnoticed for ever.
    const built = routes();
    for (const route of NOT_IN_SITEMAP.exact) {
      expect(built, route).toContain(route);
    }
    for (const folder of NOT_IN_SITEMAP.under) {
      expect(
        built.filter((route) => route.startsWith(folder)).length,
        `nothing is built under ${folder}`
      ).toBeGreaterThan(0);
    }
  });
});

describe('sitemapEntries', () => {
  const published = [
    '/',
    '/azure',
    '/azure/news',
    '/azure/audio',
    '/tools/landing-zone',
    '/tools/resources',
    '/tools/decisions',
    '/templates/blog',
  ];

  it('lists the kept pages, then the privacy policy and the terms of service', () => {
    expect(sitemapEntries(published, null)).toEqual({
      kept: [
        '/',
        '/azure',
        '/azure/news',
        '/azure/audio',
        '/tools/landing-zone',
        '/privacy-policy',
        '/terms-of-service',
      ],
      dropped: [],
      hidden: ['/tools/resources', '/tools/decisions', '/templates/blog'],
      second: [],
    });
  });

  it('lists a page with two addresses at its main one only', () => {
    const result = sitemapEntries(
      ['/', '/education/labs/a-lab', '/azure/education/labs/a-lab'],
      null,
      {},
      { '/education/labs/a-lab': '/azure/education/labs/a-lab' }
    );
    expect(result.kept).toEqual([
      '/',
      '/azure/education/labs/a-lab',
      '/privacy-policy',
      '/terms-of-service',
    ]);
    expect(result.second).toEqual(['/education/labs/a-lab']);
  });

  it('still drops a section page the manifest counts as empty', () => {
    const manifest = { sections: { gcp: { blog: 0 }, _unattributed: { blog: 0 } } };
    const result = sitemapEntries(['/gcp', '/gcp/blog', '/templates/blog'], manifest);
    expect(result.kept).toEqual(['/gcp', '/privacy-policy', '/terms-of-service']);
    expect(result.dropped).toEqual(['/gcp/blog']);
    expect(result.hidden).toEqual(['/templates/blog']);
  });

  it('lists each address once, even if a fixed row is also a built page', () => {
    const { kept } = sitemapEntries(['/', '/privacy-policy'], null);
    expect(kept).toEqual(['/', '/privacy-policy', '/terms-of-service']);
  });

  it('over the real list of built pages, lists no second address and no page marked do-not-index', () => {
    const { kept } = sitemapEntries(routes(), null);
    expect(kept.length).toBeGreaterThan(50);
    // The older second addresses are no longer built, so they cannot be here.
    expect(
      kept.filter((route) => /^\/[a-z]+\/(rss|audio-architecture|coder-corner)$/.test(route))
    ).toEqual([]);
    expect(kept).not.toContain('/finops/architectures');
    expect(kept.filter((route) => route.startsWith('/templates/'))).toEqual([]);
    expect(kept).not.toContain('/tools/resources');
    expect(kept).not.toContain('/tools/decisions');
    expect(kept).toEqual(
      expect.arrayContaining([
        '/tools/landing-zone',
        '/azure/news',
        '/azure/audio',
        '/privacy-policy',
        '/terms-of-service',
      ])
    );
  });
});

describe('the privacy and terms rows', () => {
  it('use the address the footer links to, and a file stands behind each', () => {
    // Each row of the sitemap's fixed list has a file here, and no more.
    expect(Object.keys(LEGAL_PAGES).sort()).toEqual([...FIXED_SITEMAP_ROUTES].sort());
    for (const route of FIXED_SITEMAP_ROUTES) {
      expect(FOOTER, `the footer does not link ${route}`).toContain(`href="${route}"`);
      // The host serves `public/<name>.html` at `/<name>` because the site
      // uses no closing slash.
      expect(LEGAL_PAGES[route]).not.toThrow();
    }
    expect(config.trailingSlash).toBe('never');
  });

  it('are not sent anywhere else by a hosting rule', () => {
    const ruled = config.routes.filter((rule) => rule.redirect || rule.rewrite);
    for (const route of FIXED_SITEMAP_ROUTES) {
      expect(ruled.map((rule) => rule.route)).not.toContain(route);
    }
  });
});

describe('the "do not index" tag in a built page', () => {
  it('is kept in the head when the page sets it', () => {
    // The page sets the tag through NoIndex; the pre-render hands the head it
    // collected to injectIntoTemplate, which must not lose it.
    const template =
      '<html><head><title>Site</title></head><body><div id="root"></div></body></html>';
    const html = injectIntoTemplate(
      template,
      {
        head: '<title>Resources</title>\n<meta data-rh="true" name="robots" content="noindex"/>',
        body: '<main>Coming Soon</main>',
      },
      '/tools/resources'
    );
    const head = html.slice(0, html.indexOf('</head>'));
    expect(head).toMatch(/<meta[^>]*name="robots"[^>]*content="noindex"/);
  });

  it.each(Object.keys(PAGES_LEFT_OUT))('is set by %s, a page the sitemap leaves out', (file) => {
    expect(PAGES_LEFT_OUT[file]).toContain('<NoIndex />');
  });
});
