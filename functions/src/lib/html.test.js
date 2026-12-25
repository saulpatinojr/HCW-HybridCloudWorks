import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { MAX_DEPTH, MAX_FRAGMENT_CHARS, MAX_NODES, loadHtml } from './html.js';
import { sanitizeSubmittedHtml } from './sanitize-html.js';
import { extractArticle, extractPublishedDate } from './content/scrape.js';
import { plainText } from './rss/feeds.js';

const deep = (levels, inside) => '<div>'.repeat(levels) + inside + '</div>'.repeat(levels);

/**
 * What the reader gave for these pages while it was still the cheerio package,
 * recorded on 2026-12-24 just before cheerio was replaced. The reader, the
 * cleaner of visitors' submissions and the article reader must still give the
 * same, to the letter.
 */
const recorded = JSON.parse(readFileSync(new URL('./__fixtures__/html-parity.json', import.meta.url), 'utf8'));

describe.each(recorded.cases)('the same as the recording: $name', (page) => {
  const load = () => (page.fragment ? loadHtml(page.html, null, false) : loadHtml(page.html));

  it('gives the same HTML and text for the whole page', () => {
    const $ = load();
    expect($.html()).toBe(page.rootHtml);
    expect($.text()).toBe(page.rootText);
  });

  it.each(recorded.selectors)('finds the same with %s', (selector) => {
    const $ = load();
    const want = page.selectors[selector];
    const found = $(selector);
    expect(found).toHaveLength(want.count);
    expect(found.toArray().map((el) => el.tagName)).toEqual(want.tags);
    expect(found.text()).toBe(want.text);
    expect(found.html()).toBe(want.html);
    expect(found.first().text()).toBe(want.firstText);
    for (const name of recorded.attrs) expect(found.attr(name)).toBe(want.attrs[name]);
    if (want.eachText) expect(found.toArray().map((el) => $(el).text())).toEqual(want.eachText);
  });

  it('is the same after elements are taken out', () => {
    const $ = load();
    $('nav, table, script, style').remove();
    expect($.html()).toBe(page.afterRemoveHtml);
    expect($.text()).toBe(page.afterRemoveText);
  });

  it('is cleaned and read the same by the callers', () => {
    expect(sanitizeSubmittedHtml(page.html)).toBe(page.sanitized);
    expect(plainText(page.html)).toBe(page.plainText);
    if (page.fragment) return;
    expect(extractArticle(page.html, 'https://example.com/dir/page.html')).toEqual(page.article);
    expect(extractPublishedDate(page.html)?.toISOString() ?? null).toBe(page.published);
  });
});

describe('loadHtml', () => {
  it('keeps the outer levels of a page nested too deep', () => {
    const page = `<p>start</p>${deep(20_000, 'the end')}<p>after</p>`;
    const $ = loadHtml(page);
    expect($.text()).toBe('startafter');
    expect($('div')).toHaveLength(MAX_DEPTH - 2);
  });
  it('keeps the first parts of a page with too many', () => {
    const parts = loadHtml('<i></i>'.repeat(MAX_NODES + 50), null, false).root().childNodes;
    expect(parts).toHaveLength(MAX_NODES);
  });
  it('cuts every level still open when the parts run out', () => {
    const page = `<div>${'<i></i>'.repeat(MAX_NODES)}</div><p>after</p>`;
    const [list, ...rest] = loadHtml(page, null, false).root().childNodes;
    expect(list.childNodes).toHaveLength(MAX_NODES - 1);
    expect(rest).toEqual([]);
  });
  it('counts what is inside a template towards the limits', () => {
    const $ = loadHtml(`<template>${'<i></i>'.repeat(MAX_NODES + 50)}</template>`, null, false);
    expect($('i')).toHaveLength(MAX_NODES - 1);
  });
  it('reads anything that is not text as text', () => {
    expect(loadHtml(undefined).text()).toBe('');
    expect(loadHtml(null, null, false).html()).toBe('');
    expect(loadHtml(42, null, false).text()).toBe('42');
  });
});

describe('what a list of found elements does', () => {
  it('sets, reads and removes attributes', () => {
    const $ = loadHtml('<a href="x">one</a><a>two</a>', null, false);
    expect($('a').attr('href')).toBe('x');
    expect($('p').attr('href')).toBeUndefined();
    $('a').attr('rel', 'nofollow').attr('href', 'y');
    expect($.html()).toBe('<a href="y" rel="nofollow">one</a><a rel="nofollow" href="y">two</a>');
    $('a').removeAttr('href');
    expect($.html()).toBe('<a rel="nofollow">one</a><a rel="nofollow">two</a>');
  });
  it('gives null HTML and empty text for an empty list', () => {
    const $ = loadHtml('<p>a</p>', null, false);
    expect($('h1').html()).toBeNull();
    expect($('h1').text()).toBe('');
    expect($('h1').first()).toHaveLength(0);
  });
  it('takes elements out with what is inside, nested ones too', () => {
    const $ = loadHtml('<div><b>1<b>2</b></b>a<i>3</i>b</div><b>4</b>c', null, false);
    $('b, i').remove();
    expect($.html()).toBe('<div>ab</div>c');
  });
  it('unwraps elements, nested ones too, and keeps the order', () => {
    const $ = loadHtml('<x>1<x>2<b>3</b></x>4</x><p>5<x>6</x></p><x></x>7', null, false);
    $('x').unwrap();
    expect($.html()).toBe('12<b>3</b>4<p>56</p>7');
    expect($('x')).toHaveLength(0);
  });
  it('wraps one element, a list of them, or a list already made', () => {
    const $ = loadHtml('<p>a</p><p>b</p>', null, false);
    const all = $('p');
    expect($(all)).toBe(all);
    expect($(all.toArray()).text()).toBe('ab');
    expect($(all.toArray()[1]).text()).toBe('b');
    expect($(null)).toHaveLength(0);
    expect($(undefined).text()).toBe('');
  });
});

describe('the selectors it reads', () => {
  const $ = loadHtml(
    '<main><div><article id="a" class="one two">in</article></div></main><article class="two">out</article><script type="TEXT/X">s</script>',
    null,
    false
  );
  it('reads tags, classes, ids, attribute values, lists and "inside"', () => {
    expect($('article')).toHaveLength(2);
    expect($('ARTICLE')).toHaveLength(2);
    expect($('main article').text()).toBe('in');
    expect($('div main article')).toHaveLength(0);
    expect($('main div article.one.two#a')).toHaveLength(1);
    expect($('.two')).toHaveLength(2);
    expect($('.Two')).toHaveLength(0);
    expect($('#a, script').toArray().map((el) => el.tagName)).toEqual(['article', 'script']);
    expect($('[class="two"]').text()).toBe('out');
    expect($('script[type="text/x"]')).toHaveLength(1);
    expect($('*')).toHaveLength(5);
  });
  it.each([
    'main > article',
    'a:first-child',
    '[href]',
    'a + b',
    'a ~ b',
    "[name='y']",
    '',
    'a,',
    '[name^="y"]',
    ':not(a)',
    // HTML compares these values without regard to capitals; refused, not guessed.
    'link[rel="canonical"]',
    'meta[http-equiv="refresh"]',
    // A value with a space, a comma or a bracket in it.
    'meta[name="a b"]',
    'meta[name="a,b"]',
    'meta[name="a]b"]',
  ])(
    'refuses %j out loud, so an unknown selector never quietly finds nothing',
    (selector) => {
      expect(() => $(selector)).toThrow(/does not read the selector/);
    }
  );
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

  // The shapes the six advisories describe. Each is a fraction of a second
  // on its own. CI runs these while measuring coverage, which makes them
  // about four times slower: the wide page took 2.1 to 3.3 seconds there,
  // and failed a 3 second ceiling on 2026-12-25 with nothing wrong. The
  // ceiling is there to catch a walk that grows with the square of the page
  // (minutes, not seconds), so it is set well clear of a busy machine.
  const CEILING_MS = 15_000;
  const within = (ms, work) => {
    const started = performance.now();
    work();
    expect(performance.now() - started).toBeLessThan(ms);
  };
  it('are quick on a very deep page', () => {
    const page = deep(20_000, '<a id="x" href="/x">t</a>');
    within(CEILING_MS, () => {
      const $ = loadHtml(page);
      $('div, a').each((_, el) => $(el).text());
      $('main div').text();
      $('#x').remove();
      sanitizeSubmittedHtml(page);
      extractArticle(page, 'https://example.com/a');
    });
  });
  it('are quick on one element with a great many attributes', () => {
    const names = Array.from({ length: 40_000 }, (_, i) => `a${i}`).join(' ');
    for (const tag of ['p', 'img', 'x-y']) {
      within(CEILING_MS, () => {
        expect(sanitizeSubmittedHtml(`<${tag} ${names} title="t">x</${tag}>`)).not.toContain('a1');
      });
    }
  });
  it('are quick on a very wide page', () => {
    const wide = '<x-y onclick="a"><b>t</b></x-y><link><i>k</i>'.repeat(20_000);
    within(CEILING_MS, () => {
      const $ = loadHtml(wide);
      $('b, i, x-y').each((_, el) => $(el).text());
      $('x-y').remove();
      expect(sanitizeSubmittedHtml(wide)).toMatch(/^<b>t<\/b><i>k<\/i><b>t<\/b>/);
      plainText(wide);
      extractArticle(wide, 'https://example.com/a');
    });
  });

  const src = fileURLToPath(new URL('..', import.meta.url));
  const files = readdirSync(src, { recursive: true })
    .map((name) => join(src, name))
    .filter((name) => name.endsWith('.js') && !name.endsWith('.test.js'));
  const holding = (pattern) =>
    files
      .filter((name) => pattern.test(readFileSync(name, 'utf8')))
      .map((name) => relative(src, name).replaceAll('\\', '/'));

  it('never load cheerio or the packages it came with', () => {
    // domutils is the package with Dependabot alerts 197 to 202; the others
    // bring it in. This file reads HTML with parse5 and nothing else.
    expect(holding(/(?:from|import|require)[\s(]*['"](?:cheerio|cheerio-select|htmlparser2|domutils|css-select)(?:\/[^'"]*)?['"]/)).toEqual([]);
    const lock = JSON.parse(readFileSync(join(src, '..', 'package-lock.json'), 'utf8'));
    const installed = Object.keys(lock.packages).map((name) => name.split('node_modules/').at(-1));
    for (const name of ['cheerio', 'cheerio-select', 'htmlparser2', 'domutils', 'css-select']) {
      expect(installed).not.toContain(name);
    }
  });
  it('read HTML only through this loader', () => {
    // The loader's own three parts are not for callers.
    const parts = holding(/from\s+['"][^'"]*\/html-(?:tree|select|found)\.js['"]/);
    expect(parts.filter((name) => !/^lib\/html(-\w+)?\.js$/.test(name))).toEqual([]);
    expect(holding(/(?:from|import|require)[\s(]*['"]parse5(?:\/[^'"]*)?['"]/)).toEqual(['lib/html-found.js', 'lib/html.js']);
  });
});
