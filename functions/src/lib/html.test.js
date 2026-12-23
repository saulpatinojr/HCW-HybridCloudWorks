import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { load } from 'cheerio';
import { MAX_DEPTH, MAX_FRAGMENT_CHARS, MAX_NODES, loadHtml } from './html.js';
import { sanitizeSubmittedHtml } from './sanitize-html.js';
import { extractArticle } from './content/scrape.js';
import { plainText } from './rss/feeds.js';

const deep = (levels, inside) => '<div>'.repeat(levels) + inside + '</div>'.repeat(levels);

describe('loadHtml', () => {
  it('gives an ordinary page exactly as cheerio does, as a page and as a fragment', () => {
    const page =
      '<!doctype html><html><head><title>T</title></head><body><!-- c --><p>a <b>b</b></p><template><i>t</i></template><script>let x = "<p>";</script></body></html>';
    expect(loadHtml(page).html()).toBe(load(page).html());
    expect(loadHtml(page, null, false).html()).toBe(load(page, null, false).html());
    expect(loadHtml('').html()).toBe(load('').html());
  });
  it('keeps the outer levels of a page nested too deep, which cheerio alone cannot read', () => {
    const page = `<p>start</p>${deep(20_000, 'the end')}<p>after</p>`;
    expect(() => load(page).text()).toThrow(RangeError);
    const $ = loadHtml(page);
    expect($.text()).toBe('startafter');
    expect($('div')).toHaveLength(MAX_DEPTH - 2);
  });
  it('keeps the first parts of a page with too many, and leaves it whole to walk', () => {
    const parts = loadHtml('<i></i>'.repeat(MAX_NODES + 50), null, false).root()[0].children;
    expect(parts).toHaveLength(MAX_NODES);
    expect(parts.at(-1).next).toBeNull();
  });
  it('cuts every level still open when the parts run out', () => {
    const page = `<div>${'<i></i>'.repeat(MAX_NODES)}</div><p>after</p>`;
    const [list, ...rest] = loadHtml(page, null, false).root()[0].children;
    expect(list.children).toHaveLength(MAX_NODES - 1);
    expect(list.next).toBeNull();
    expect(rest).toEqual([]);
  });
});

describe('the limits', () => {
  it('are the ones that were measured', () => {
    expect([MAX_DEPTH, MAX_NODES, MAX_FRAGMENT_CHARS]).toEqual([512, 50_000, 400_000]);
  });
  it('read only the start of a very long fragment, and all of a page', () => {
    const long = 'a'.repeat(MAX_FRAGMENT_CHARS + 10);
    expect(loadHtml(long, null, false).text()).toHaveLength(MAX_FRAGMENT_CHARS);
    expect(loadHtml(long).text()).toHaveLength(MAX_FRAGMENT_CHARS + 10);
  });
});

describe('the readers of outside HTML', () => {
  it('come through a page nested 20,000 levels deep', () => {
    const page = `<p>kept</p>${deep(20_000, 'lost')}`;
    expect(plainText(page)).toBe('kept');
    expect(sanitizeSubmittedHtml(page)).toContain('<p>kept</p>');
    expect(extractArticle(page, 'https://example.com/a').contentText).toContain('kept');
  });

  const src = fileURLToPath(new URL('..', import.meta.url));
  const files = readdirSync(src, { recursive: true })
    .map((name) => join(src, name))
    .filter((name) => name.endsWith('.js') && !name.endsWith('.test.js'));
  const holding = (pattern) =>
    files
      .filter((name) => pattern.test(readFileSync(name, 'utf8')))
      .map((name) => relative(src, name).replaceAll('\\', '/'));

  it('all use this loader', () => {
    expect(holding(/(?:from|import|require)[\s(]*['"](?:cheerio|htmlparser2|domutils)(?:\/[^'"]*)?['"]/)).toEqual([
      'lib/html.js',
    ]);
  });
  it('never use cheerio .find(), the one call the limits do not make safe', () => {
    // Over a minute on a page inside the limits (alert 201). `$('a b')` finds
    // the same things without the slow step.
    // `$('b', $('a'))` is the same call written another way.
    expect(holding(/\.find\(\s*['"`]|\$\(\s*(['"`])[^'"`]*\1\s*,/)).toEqual([]);
  });
});
