// @vitest-environment node
/**
 * The Designs page and the Articles page as the build writes them.
 *
 * The build refuses a page with almost no text on it (a shell: a page that
 * shows only its name and "loading", which a search engine reads as empty).
 * On 2026-12-30 the Articles page was exactly that, the build of its pull
 * request stopped there, and no unit test had noticed because none draws a
 * page the way the build does. This one does: it renders each page with the
 * build's own renderer, hands it what the build hands it, and asks the
 * build's own check.
 */
import { describe, expect, it } from 'vitest';
import { render, routes } from '../../../scripts/prerender-entry.jsx';
import { judgeRender } from '../../../scripts/prerender-html.mjs';
import { readArticlesSeed, seedFor } from '../../../scripts/prerender-routes.mjs';
import { BLUEPRINTS_BY_PROVIDER } from '@/data/blueprintCatalogue';
import { ARTICLES_BUILT_KEY } from '@/lib/articlesPage';

// A made-up manifest, in the shape of frontend/data/content-manifest.json.
const MANIFEST = {
  routes: ['/azure/blog/example-one', '/aws/blog/example-two', '/gcp/blog/example-three'],
  data: Object.fromEntries(
    ['one', 'two', 'three'].map((name, place) => [
      `article:example-${name}`,
      {
        title: `Example article ${name}`,
        summary: `A made-up summary of example article ${name}, long enough to be a sentence.`,
        publishedAt: `2026-0${place + 1}-05T00:00:00.000Z`,
        type: 'blog',
      },
    ])
  ),
};

const textOf = (html) =>
  html
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

describe('the Articles page as the build writes it', () => {
  it('is built with the articles the manifest names, and passes the build’s check', async () => {
    expect(routes(MANIFEST)).toContain('/articles');
    const seed = seedFor(MANIFEST, '/articles', readArticlesSeed(MANIFEST));
    expect(seed[ARTICLES_BUILT_KEY]).toHaveLength(3);

    const rendered = await render('/articles', seed);
    expect(judgeRender('/articles', rendered)).toEqual({ ok: true });
    // Newest first, each a link to the page the build writes for it.
    const links = [...rendered.html.matchAll(/href="(\/[a-z]+\/blog\/[^"]+)"/g)].map((m) => m[1]);
    expect(links).toEqual([
      '/gcp/blog/example-three',
      '/aws/blog/example-two',
      '/azure/blog/example-one',
    ]);
    expect(textOf(rendered.html)).toContain('Example article three');
    expect(textOf(rendered.html)).toContain('Mar 5, 2026');
  });

  it('is built with the first article alone, however little that article says', async () => {
    const one = {
      routes: ['/azure/blog/first'],
      data: { 'article:first': { title: 'First', publishedAt: '2026-01-05', type: 'blog' } },
    };
    const rendered = await render('/articles', seedFor(one, '/articles', readArticlesSeed(one)));
    // Under the length the build asks of any other page, so the mark is what lets it through.
    expect(textOf(rendered.html).length).toBeLessThan(420);
    expect(judgeRender('/articles', rendered)).toEqual({ ok: true });
  });

  it('with no articles to hand it would be a shell, which is why the route is then left out', async () => {
    const none = { routes: [], data: {} };
    expect(routes(none)).not.toContain('/articles');
    expect(routes()).not.toContain('/articles');
    const rendered = await render('/articles', null);
    expect(judgeRender('/articles', rendered).failure).toMatch(/a shell, not a page/);
  });
});

describe('the Designs page as the build writes it', () => {
  it('is built with every design kept in the repository, and passes the build’s check', async () => {
    const rendered = await render('/designs', null);
    expect(judgeRender('/designs', rendered)).toEqual({ ok: true });
    const text = textOf(rendered.html);
    const designs = Object.values(BLUEPRINTS_BY_PROVIDER).flat();
    expect(designs.length).toBeGreaterThan(0);
    for (const design of designs)
      expect(rendered.html).toContain(`/architecture-designs/${design.slug}"`);
    expect(text).toContain('Designs');
  });
});
