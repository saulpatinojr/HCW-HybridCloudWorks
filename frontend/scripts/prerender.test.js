/**
 * The two transformations that decide whether a pre-rendered page is correct.
 *
 * Both are easy to get subtly wrong in ways nothing else would catch. A page
 * with two `<title>` elements still renders; a page whose head tags leaked into
 * the body still renders; a page whose body was dropped still renders. All three
 * look fine in a browser and are wrong for exactly the audience this feature
 * exists to serve — crawlers and unfurlers, which never load the JavaScript that
 * would paper over the mistake.
 */
import { describe, it, expect } from 'vitest';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  dedupeRoutes,
  sitemapRoutes,
  staticSectionItems,
  findStreamedBoundary,
  judgeRender,
  splitHead,
  injectIntoTemplate,
  canonicalFor,
  mainRouteFor,
  socialTags,
  seedAttribute,
  seedFor,
  seedKeyFor,
  readSpeakingSeed,
  sitemapEntries,
  outputPathFor,
  SEED_ATTRIBUTE,
  MOUNT_POINT_PATTERN,
} from './prerender.mjs';
import { routes as prerenderRoutes } from './prerender-entry.jsx';
// Imported rather than read from a path, so the JSON is parsed once by the
// bundler and a malformed file fails at import instead of mid-assertion.
//
// An earlier version of this comment justified the import by claiming that
// under Vitest `import.meta.url` is a Vite module id rather than a file: URL,
// so `fileURLToPath` on it throws. That is not true here and the roots below
// depend on it not being true, so it is corrected rather than deleted —
// vitest 4.1.11 reports
//
//     file:///…/frontend/scripts/prerender.test.js
//
// which `fileURLToPath` resolves, from the repository root and from frontend/
// alike. Measured, not assumed: a false warning left in place would tell the
// next reader the root resolution below is unsafe.
import swaConfig from '../staticwebapp.config.json';

// Every path in this file is resolved from THIS MODULE, never from
// process.cwd(). The distance from this file to the frontend package and to the
// repository root is fixed; the distance from the working directory is whatever
// the runner happened to be in. Reading them as cwd-relative passed under
// `cd frontend && npm test` — the way CI invokes this — and failed from the
// repository root with ENOENT on paths pointing outside the repository, so the
// suite guarding the deploy could not be run from the one place someone would
// run every suite from.
const FRONTEND_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const REPO_ROOT = join(FRONTEND_ROOT, '..');

/**
 * The browser's side of `escapeAttr`, so a round-trip assertion tests the
 * escaping rather than restating it. Deliberately not a DOM parse: these tests
 * run in node, and a hand-written inverse fails loudly if `escapeAttr` ever
 * grows an escape this does not know about.
 */
function unescapeAttr(value) {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&');
}

const TEMPLATE = [
  '<!DOCTYPE html>',
  '<html lang="en">',
  '  <head>',
  '    <meta charset="UTF-8" />',
  '    <title>Hybrid Cloud Works</title>',
  '  </head>',
  '  <body>',
  '    <div id="root"></div>',
  '    <script type="module" src="/assets/index.js"></script>',
  '  </body>',
  '</html>',
].join('\n');

describe('splitHead', () => {
  it('lifts the run of hoisted tags React emits before the body', () => {
    // React 19 hoists <title>/<meta>/<link> from anywhere in the tree to the
    // front of the stream. Left in place they would render as visible content
    // inside <div id="root">.
    const rendered =
      '<link rel="preload" as="image" href="/a.png"/>' +
      '<title>About | HCW</title>' +
      '<div class="page">hello</div>';

    const { head, body } = splitHead(rendered);
    expect(head).toContain('<title>About | HCW</title>');
    expect(head).toContain('<link rel="preload"');
    expect(body).toBe('<div class="page">hello</div>');
  });

  it('stops at the first body element and never eats page content', () => {
    const { head, body } = splitHead('<div><title>not hoisted</title></div>');
    expect(head).toBe('');
    expect(body).toBe('<div><title>not hoisted</title></div>');
  });

  it('handles a render with no head tags at all', () => {
    const { head, body } = splitHead('<main>only body</main>');
    expect(head).toBe('');
    expect(body).toBe('<main>only body</main>');
  });

  it('keeps paired tags whole rather than splitting mid-element', () => {
    const { head, body } = splitHead('<style>.a{color:red}</style><p>x</p>');
    expect(head).toBe('<style>.a{color:red}</style>');
    expect(body).toBe('<p>x</p>');
  });
});

describe('injectIntoTemplate', () => {
  it('renders the body into the mount point, keeping the id for hydration', () => {
    const html = injectIntoTemplate(TEMPLATE, { head: '', body: '<p>hello</p>' }, '/about');
    expect(html).toContain('<p>hello</p></div>');
    expect(html).toContain('id="root"');
  });

  // THE STAMP IS WHAT MAKES HYDRATION SAFE (T-714). navigationFallback serves
  // /index.html — the home page's markup — for any path without a file of its
  // own, at HTTP 200. Without a stamp to compare against, main.jsx would
  // hydrate the admin tree against the home page DOM on every /admin route.
  it('stamps the mount point with the route it rendered', () => {
    const html = injectIntoTemplate(TEMPLATE, { head: '', body: '<p>x</p>' }, '/aws/blog/thing');
    expect(html).toContain('data-prerendered-route="/aws/blog/thing"');
  });

  // This assertion failed when it was written, and NOT on the stamp: it matched
  // the canonical link, which interpolated the route raw while every other tag
  // beside it went through escapeAttr. A route of `/a"><script>x` closed the
  // href and put a live element in <head>. Kept as one test because it is one
  // property — no route reaches the document unescaped, by any path.
  it('lets no route break out of an attribute, in the stamp or the canonical', () => {
    const html = injectIntoTemplate(TEMPLATE, { head: '', body: '<p>x</p>' }, '/a"><script>x');
    expect(html).not.toContain('"><script>x');
    expect(html).toContain('&quot;');

    const [, stamp] = /data-prerendered-route="([^"]*)"/.exec(html) || [];
    expect(stamp).toBeTruthy();
    expect(stamp).not.toContain('<');

    const [, canonical] = /rel="canonical" href="([^"]*)"/.exec(html) || [];
    expect(canonical).toBeTruthy();
    expect(canonical).not.toContain('<');
  });

  it('emits no seed attribute for a route that was given no data', () => {
    const html = injectIntoTemplate(TEMPLATE, { head: '', body: '<p>x</p>' }, '/about', null);
    expect(html).not.toContain(SEED_ATTRIBUTE);
  });

  it('emits the seed attribute for a route that was given data', () => {
    const seed = { 'article:x': { title: 'T' } };
    const html = injectIntoTemplate(TEMPLATE, { head: '', body: '<p>x</p>' }, '/a/blog/x', seed);
    expect(html).toContain(SEED_ATTRIBUTE);
    const [, encoded] = new RegExp(`${SEED_ATTRIBUTE}="([^"]*)"`).exec(html);
    expect(JSON.parse(unescapeAttr(encoded))).toEqual(seed);
  });

  // The seed has to be INSIDE the opening tag of the mount point, not trailing
  // after it. Getting this wrong emits `<div id="root">...</div> data-...="{}"`,
  // which is visible text on the page and an absent seed — and the page still
  // renders, so only an assertion catches it.
  it('puts the seed on the mount point rather than after it', () => {
    const seed = { 'article:x': { title: 'T' } };
    const html = injectIntoTemplate(TEMPLATE, { head: '', body: '<p>x</p>' }, '/a/blog/x', seed);
    expect(html).toMatch(new RegExp(`<div id="root"[^>]*\\s${SEED_ATTRIBUTE}="[^"]*"[^>]*>`));
  });

  it('REPLACES the template title rather than adding a second one', () => {
    // Two titles is not a tie a crawler resolves the way you would hope, and
    // the template's is the generic "Hybrid Cloud Works" this feature exists
    // to get rid of.
    const html = injectIntoTemplate(TEMPLATE, {
      head: '<title>About | HCW</title>',
      body: '<p>x</p>',
    });
    expect(html.match(/<title\b/gi)).toHaveLength(1);
    expect(html).toContain('<title>About | HCW</title>');
    expect(html).not.toContain('<title>Hybrid Cloud Works</title>');
  });

  it('keeps the template title when the route supplies none', () => {
    // A route with no title of its own is better off with the site title than
    // with none at all.
    const html = injectIntoTemplate(TEMPLATE, {
      head: '<meta name="description" content="d"/>',
      body: '<p>x</p>',
    });
    expect(html).toContain('<title>Hybrid Cloud Works</title>');
    expect(html).toContain('<meta name="description"');
  });

  it('puts head tags inside <head>, not adrift in the body', () => {
    const html = injectIntoTemplate(TEMPLATE, {
      head: '<meta name="description" content="d"/>',
      body: '<p>x</p>',
    });
    const headEnd = html.indexOf('</head>');
    expect(html.indexOf('<meta name="description"')).toBeLessThan(headEnd);
  });

  it('leaves the client bundle script in place — this is additive, not a replacement', () => {
    // If the script were dropped the page would look right and be inert: no
    // navigation, no interactivity, and nothing about the HTML would say so.
    const html = injectIntoTemplate(TEMPLATE, { head: '', body: '<p>x</p>' });
    expect(html).toContain('<script type="module" src="/assets/index.js"></script>');
  });

  it('refuses a template with no mount point instead of writing a page with no content', () => {
    expect(() =>
      injectIntoTemplate('<html><body></body></html>', { head: '', body: '<p>x</p>' })
    ).toThrow(/no <div id="root">/);
  });
});

describe('the SPA fallback must not be a pre-rendered page', () => {
  const config = swaConfig;

  // Every rewrite in the config: the app-only areas' route rules and the 404
  // override. The catch-all `navigationFallback` was removed for #1613; the
  // rules that replaced it are pinned in src/lib/not-found-routing.test.js.
  const rewrites = () => [
    ...config.routes.filter((rule) => rule.rewrite).map((rule) => rule.rewrite),
    config.responseOverrides['404'].rewrite,
  ];

  it('rewrites to the shell, never to index.html', () => {
    // index.html is the pre-rendered HOME PAGE. Pointing a rewrite at it
    // serves the site's front page, in full, for every URL it covers — every
    // mistyped link and every unpublished slug. That is unbounded duplicate
    // content, and it is worse than the empty shell it replaced. Measured on
    // the preview host on 2026-08-23, before the fix: /definitely-not-real
    // returned 200 with the home page's title and body.
    expect(rewrites().length).toBeGreaterThan(1);
    for (const target of rewrites()) {
      expect(target).toBe('/app-shell.html');
    }
  });

  it('sends the 404 override to the shell, with the 404 status kept', () => {
    expect(config.responseOverrides['404'].rewrite).toBe('/app-shell.html');
    expect(config.responseOverrides['404'].statusCode).toBe(404);
  });

  it('names a file the pre-render step actually writes', () => {
    // A rewrite target that does not exist is a 404 for every admin page and
    // a blank not-found page for every unknown one.
    const source = readFileSync(join(FRONTEND_ROOT, 'scripts', 'prerender.mjs'), 'utf8');
    for (const target of new Set(rewrites())) {
      expect(source).toContain(`'${target.replace(/^\//, '')}'`);
    }
  });
});

describe('metadata contract', () => {
  it('canonical is route-specific, apex, and NOT trailing-slashed', () => {
    // Non-trailing because `trailingSlash: "always"` in Static Web Apps
    // redirects every path including files: /assets/*.js, /icons/*.png and
    // /sitemap.xml all 301'd, costing a round trip per asset per page load.
    expect(canonicalFor('/')).toBe('https://hybridcloudworks.com/');
    expect(canonicalFor('/about')).toBe('https://hybridcloudworks.com/about');
    expect(canonicalFor('/azure/blog')).toBe('https://hybridcloudworks.com/azure/blog');
  });

  it('normalises whatever slash form the route list uses', () => {
    // The canonical must not depend on how a route happened to be written.
    expect(canonicalFor('/about/')).toBe(canonicalFor('/about'));
  });

  it('never emits a bare-origin canonical for a sub-route', () => {
    // The original bug in one line: every page claimed to be the home page.
    for (const route of ['/about', '/azure', '/azure/education']) {
      expect(canonicalFor(route)).not.toBe('https://hybridcloudworks.com/');
    }
  });

  it('fills the tags a page did not supply', () => {
    const tags = socialTags('', '/about', 'About | HCW');
    expect(tags).toContain('rel="canonical" href="https://hybridcloudworks.com/about"');
    expect(tags).toContain('property="og:url" content="https://hybridcloudworks.com/about"');
    expect(tags).toContain('property="og:title" content="About | HCW"');
    expect(tags).toContain('name="twitter:card"');
  });

  it('does NOT overwrite what a page said about itself', () => {
    // /azure/news sets its own og:title via NewsPage. Clobbering it with the
    // document title would make this feature a downgrade for the pages that
    // already had metadata.
    const head = '<meta property="og:title" content="Azure Platform News" />';
    const tags = socialTags(head, '/azure/news', 'Azure Platform News | Hybrid Cloud Works');
    expect(tags).not.toContain('property="og:title"');
    expect(tags).toContain('rel="canonical"');
  });

  it('og:url always agrees with the canonical', () => {
    // Two contradictory signals are worse than one, and they are written by
    // different lines, so nothing else would catch them diverging.
    const tags = socialTags('', '/azure/blog', 'T');
    const [, canonical] = /rel="canonical" href="([^"]+)"/.exec(tags);
    const [, ogUrl] = /property="og:url" content="([^"]+)"/.exec(tags);
    expect(ogUrl).toBe(canonical);
  });

  it('escapes quotes so a title cannot break out of the attribute', () => {
    const tags = socialTags('', '/x', 'A "quoted" title');
    expect(tags).toContain('&quot;quoted&quot;');
    expect(tags).not.toMatch(/content="A "quoted"/);
  });

  it('omits a description rather than inventing one', () => {
    const tags = socialTags('', '/about', 'About');
    expect(tags).not.toContain('og:description');
  });

  it('strips the template canonical even when the route supplies none', () => {
    // The template's is hardcoded to the home page. Leaving it means either a
    // wrong canonical or two competing ones.
    const template =
      '<html><head><link rel="canonical" href="https://hybridcloudworks.com" /><title>T</title></head><body><div id="root"></div></body></html>';
    const html = injectIntoTemplate(template, { head: '', body: '<p>x</p>' }, '/about');
    expect(html.match(/rel="canonical"/g)).toHaveLength(1);
    expect(html).toContain('href="https://hybridcloudworks.com/about"');
  });
});

describe('the canonical form must match how the platform serves', () => {
  it('agrees with staticwebapp.config.json trailingSlash', () => {
    // These two were set independently and disagreed for one deploy: canonical
    // said /about/ while the config said "never". A canonical pointing at a URL
    // that redirects is worse than no canonical, and nothing else compares them.
    const trailing = swaConfig.trailingSlash;
    const canonical = canonicalFor('/about');
    if (trailing === 'always') expect(canonical.endsWith('/')).toBe(true);
    if (trailing === 'never') expect(canonical.endsWith('/')).toBe(false);
  });

  it('never lets a file path inherit a trailing-slash rule', () => {
    // Why "never" and not "always": Static Web Apps applies trailingSlash to
    // every path, files included.
    expect(swaConfig.trailingSlash).toBe('never');
  });
});

describe('article detail routes', () => {
  it('replaces a canonical the page rendered rather than adding a second', () => {
    // BlogDetailTemplate sets its own canonical via Helmet. Emitting one
    // regardless put TWO on all 24 article pages the first time detail routes
    // were pre-rendered. The route-derived one wins because it is what knows
    // the origin and the trailing-slash policy.
    const template = '<html><head><title>T</title></head><body><div id="root"></div></body></html>';
    const head = '<link rel="canonical" href="https://example.com/wrong/" /><title>A | HCW</title>';
    const html = injectIntoTemplate(template, { head, body: '<p>x</p>' }, '/aws/blog/my-post');

    expect(html.match(/rel="canonical"/g)).toHaveLength(1);
    expect(html).toContain('href="https://hybridcloudworks.com/aws/blog/my-post"');
    expect(html).not.toContain('example.com/wrong');
  });

  it('writes the main address a page names when it is on this site', () => {
    // A lab opens at `/education/labs/<id>` and under its provider, and names
    // the provider's address as the main one. Both signals must say so.
    const template = '<html><head><title>T</title></head><body><div id="root"></div></body></html>';
    const head =
      '<title>Lab | HCW</title><link data-rh="true" rel="canonical" href="https://hybridcloudworks.com/azure/education/labs/a-lab"/>';
    const html = injectIntoTemplate(template, { head, body: '<p>x</p>' }, '/education/labs/a-lab');

    expect(html.match(/rel="canonical"/g)).toHaveLength(1);
    expect(html).toContain(
      'rel="canonical" href="https://hybridcloudworks.com/azure/education/labs/a-lab"'
    );
    expect(html).toContain(
      'property="og:url" content="https://hybridcloudworks.com/azure/education/labs/a-lab"'
    );
    // The stamp main.jsx compares with the address bar is still this address.
    expect(html).toContain('data-prerendered-route="/education/labs/a-lab"');
  });

  it('keeps a page-supplied og:image, which only detail pages have', () => {
    const head = '<meta property="og:image" content="https://cdn.example/hero.png" />';
    const tags = socialTags(head, '/aws/blog/my-post', 'A | HCW');
    expect(tags).not.toContain('og:image');
  });
});

describe('mainRouteFor', () => {
  const link = (href) => `<link rel="canonical" href="${href}" />`;

  it('is the page’s own route when it names none', () => {
    expect(mainRouteFor('', '/azure/news')).toBe('/azure/news');
    expect(mainRouteFor('<title>T</title>', '/')).toBe('/');
  });

  it('is the address on this site the page names, without a closing slash', () => {
    expect(mainRouteFor(link('https://hybridcloudworks.com/aws/news/'), '/x')).toBe('/aws/news');
    expect(mainRouteFor(link('https://hybridcloudworks.com/'), '/')).toBe('/');
    expect(mainRouteFor(link('https://hybridcloudworks.com'), '/')).toBe('/');
  });

  it('ignores an address on any other site', () => {
    for (const href of [
      'https://example.com/aws/news',
      'https://hybridcloudworks.com.example.com/aws/news',
      '/aws/news',
      '',
    ]) {
      expect(mainRouteFor(link(href), '/x'), href).toBe('/x');
    }
  });
});

describe('seedAttribute', () => {
  it('is empty for no seed, so nothing is emitted', () => {
    expect(seedAttribute(null)).toBe('');
  });

  // Article bodies are author-written HTML, so a literal `"` or `</script>`
  // inside one is not a hypothetical. In an attribute the quote is the escape
  // that matters: an unescaped one ends the value and everything after it is
  // parsed as further attributes on the mount point.
  it('escapes the characters that would end the attribute or open a tag', () => {
    const evil = { 'article:x': { body: '"></div><img src=x onerror=alert(1)>' } };
    const out = seedAttribute(evil);

    expect(out).not.toContain('"></div>');
    expect(out).not.toContain('<img');

    const [, encoded] = new RegExp(`${SEED_ATTRIBUTE}="([^"]*)"`).exec(out);
    expect(JSON.parse(unescapeAttr(encoded))).toEqual(evil);
  });

  // THE CLOBBERING CASE THIS SHAPE EXISTS FOR. DOMPurify strips an injected
  // <script> but keeps <div id="...">, and getElementById returns the first
  // element with an id regardless of tag — so an id-addressed island inside
  // #root could be supplied by the article it belongs to. An attribute on the
  // mount point cannot: the template writes <div id="root"> ahead of anything
  // the pre-render puts inside it.
  it('carries no id for article markup to shadow', () => {
    const out = seedAttribute({ 'article:x': { title: 'T' } });
    expect(out).not.toContain('id=');
    expect(out).not.toContain('<');
  });

  // THE CONTRACT WITH main.jsx. The attribute is agreed in two files; changing
  // one without the other does not break the page, it silently stops hydration
  // and goes back to discarding the pre-rendered DOM — the exact bug T-714
  // exists for, reintroduced invisibly.
  it('uses the attribute main.jsx reads', () => {
    const mainJsx = readFileSync(join(FRONTEND_ROOT, 'src', 'main.jsx'), 'utf8');
    // dataset.prerenderedSeed is the DOM spelling of data-prerendered-seed.
    expect(SEED_ATTRIBUTE).toBe('data-prerendered-seed');
    expect(mainJsx).toContain('dataset.prerenderedSeed');
  });

  it('agrees with main.jsx on the stamp attribute name', () => {
    const mainJsx = readFileSync(join(FRONTEND_ROOT, 'src', 'main.jsx'), 'utf8');
    // dataset.prerenderedRoute is the DOM spelling of data-prerendered-route.
    expect(mainJsx).toContain('dataset.prerenderedRoute');
    const html = injectIntoTemplate(TEMPLATE, { head: '', body: '<p>x</p>' }, '/');
    expect(html).toContain('data-prerendered-route=');
  });
});

/**
 * The deploy's mount-point check, tied to the thing it checks.
 *
 * WHY THIS EXISTS. `deploy-azure-frontend.yml` greps the built `/about` page to
 * prove pre-rendering produced a page rather than a shell. Its pattern was the
 * literal `<div id="root"><[^/]`, written when the mount point carried no
 * attributes. #296 (T-714) then stamped `data-prerendered-route` onto that same
 * div, so the literal stopped existing anywhere in the output.
 *
 * The check could no longer pass. Not "was more likely to fail" — could not
 * pass, on any input, however correct. It went unnoticed because this guard
 * FAILS CLOSED: a broken check blocks the deploy instead of admitting bad
 * output, so nothing was shipped wrong and nothing looked wrong until someone
 * tried to deploy on 2026-09-01 and the run died on a perfectly good build.
 *
 * A bash literal in a workflow describing a shape this module emits is a truth
 * in two places with nothing holding them together. So the pattern now lives in
 * prerender.mjs, the workflow uses that exact text, and this test reads it back
 * OUT OF THE WORKFLOW FILE to prove the two still agree. Editing either one
 * alone fails here — in the frontend test job, minutes after the push, instead
 * of at the next deploy whenever that happens to be.
 */
describe('the deploy workflow mount-point check', () => {
  const workflow = readFileSync(
    join(REPO_ROOT, '.github', 'workflows', 'deploy-azure-frontend.yml'),
    'utf8'
  );

  it('greps for exactly the pattern prerender.mjs exports', () => {
    // Single-quoted in bash, so the pattern is literal between the quotes.
    const found = /grep -q '(<div id="root"[^']*)' dist\/about\/index\.html/.exec(workflow);
    expect(found, 'the workflow no longer greps dist/about/index.html for a mount point').not.toBe(
      null
    );
    expect(found[1]).toBe(MOUNT_POINT_PATTERN);
  });

  it('matches a real pre-rendered document', () => {
    const html = injectIntoTemplate(TEMPLATE, { head: '', body: '<main>real</main>' }, '/about');
    expect(new RegExp(MOUNT_POINT_PATTERN).test(html)).toBe(true);
  });

  it('matches when a seed rides along, including one containing a bracket', () => {
    // The case that made escapeAttr escape `>`: a raw `>` inside the attribute
    // value would end the tag as far as `[^>]*` is concerned, and the pattern
    // would look for a child element in the middle of an attribute.
    const html = injectIntoTemplate(TEMPLATE, { head: '', body: '<main>real</main>' }, '/about', {
      'public:x': { note: 'a > b' },
    });
    expect(html).toContain('&gt;');
    expect(new RegExp(MOUNT_POINT_PATTERN).test(html)).toBe(true);
  });

  it('REJECTS a shell, which is the whole point', () => {
    const shell = injectIntoTemplate(TEMPLATE, { head: '', body: '' }, '/about');
    expect(new RegExp(MOUNT_POINT_PATTERN).test(shell)).toBe(false);
  });

  it('rejects the untouched vite template', () => {
    expect(new RegExp(MOUNT_POINT_PATTERN).test(TEMPLATE)).toBe(false);
  });
});

/**
 * The live probe after the upload, tied to the page it asks for (#1613).
 *
 * The probe asked for `/news` until #1613, a page the site never builds. It
 * answered 200 only because the old catch-all sent the app to every address.
 * Once that catch-all went, every deploy would have failed after uploading.
 * So the probe now asks for `/about`, a page the build writes, and requires
 * the mark the pre-render puts on it; these tests fail when either side moves.
 */
describe('the deploy workflow live probe', () => {
  const workflow = readFileSync(
    join(REPO_ROOT, '.github', 'workflows', 'deploy-azure-frontend.yml'),
    'utf8'
  );

  it('asks for a page the build writes, and for the mark the pre-render stamps on it', () => {
    const url = /PRERENDER_URL="https:\/\/\$\{DEFAULT_HOSTNAME\}([^"]+)"/.exec(workflow);
    expect(url, 'the workflow no longer sets PRERENDER_URL').not.toBe(null);
    expect(prerenderRoutes()).toContain(url[1]);
    const mark = /PRERENDER_MARK='([^']+)'/.exec(workflow);
    expect(mark, 'the workflow no longer sets PRERENDER_MARK').not.toBe(null);
    const html = injectIntoTemplate(TEMPLATE, { head: '', body: '<main>real</main>' }, url[1]);
    expect(html).toContain(mark[1]);
  });

  it('asks for a made-up address and expects 404', () => {
    expect(workflow).toMatch(/MISSING_PATH="\/__deploy-probe-\$\{GITHUB_RUN_ID\}"/);
    expect(workflow).toMatch(/probe_url "\$\{MISSING_URL\}" "[^"]*" 404 /);
    // The address must not be one the site builds, or the probe would read 200.
    expect(prerenderRoutes().some((route) => route.startsWith('/__deploy-probe-'))).toBe(false);
  });
});

// The four checks a rendered route goes through before it is written. They
// lived inside main() until #1859 moved them out to meet the linter's
// complexity limit; this holds each answer and the order they are asked in.
describe('judgeRender', () => {
  const page = `<main>${'Real words on a real page. '.repeat(20)}</main>`;
  const ok = (html) => ({ html, errors: [] });

  it('writes a full page', () => {
    expect(judgeRender('/about', ok(page))).toEqual({ ok: true });
  });

  it('fails a route that rendered an error, naming the first one', () => {
    expect(
      judgeRender('/about', { html: page, errors: [{ message: 'boom' }, { message: 'two' }] })
    ).toEqual({ failure: '/about: rendered an error — boom' });
  });

  it('fails a streamed page before it looks at anything else', () => {
    expect(judgeRender('/x', ok(`${page}<!--$?-->data-page="not-found"`))).toEqual({
      failure:
        '/x: pending Suspense boundary (<!--$?-->) in the output (see prerender-entry.jsx progressiveChunkSize)',
    });
  });

  it('skips the 404 page, however short it is', () => {
    expect(judgeRender('/azure/code', ok('<div data-page="not-found">No</div>'))).toEqual({
      skip: true,
    });
  });

  it('fails a shell, counting the text without its tags', () => {
    expect(judgeRender('/thin', ok('<main><p>Only   a   little</p></main>'))).toEqual({
      failure: '/thin: only 13 characters of text — a shell, not a page',
    });
  });
});

describe('findStreamedBoundary', () => {
  // The three shapes Fizz emits when a completed boundary is outlined rather
  // than inlined. On 2026-09-06 every real page carried all three, passed the
  // shell floor, and was published as a spinner with a hidden copy of the
  // page (issue #370). Each shape is checked on its own.
  it('names a pending boundary marker', () => {
    expect(
      findStreamedBoundary(
        '<main><!--$?--><template id="B:0"></template><div>spin</div><!--/$--></main>'
      )
    ).toMatch(/pending Suspense boundary/);
  });

  it('names a hidden completion segment', () => {
    expect(findStreamedBoundary('<div hidden id="S:0"><main>page</main></div>')).toMatch(
      /hidden completion segment/
    );
  });

  it('names the streaming runtime, in each of its three spellings', () => {
    for (const script of [
      '$RC("B:0","S:0")',
      '$RB=[];$RV=function(a){}',
      'requestAnimationFrame(function(){$RT=performance.now()})',
    ]) {
      expect(findStreamedBoundary(`<script>${script}</script>`)).toMatch(/streaming runtime/);
    }
  });

  it('accepts a fully inline document, completed markers included', () => {
    expect(findStreamedBoundary('<main><!--$--><h1>Page</h1><!--/$--></main>')).toBeNull();
    expect(findStreamedBoundary('')).toBeNull();
  });
});

describe('dedupeRoutes', () => {
  it('renders and lists each route once, keeping first-seen order', () => {
    // The manifest carried one slug three times on 2026-09-06 (issue #373), so
    // the sitemap advertised the same URL three times.
    expect(dedupeRoutes(['/azure', '/azure/blog/x', '/aws', '/azure/blog/x', '/azure'])).toEqual([
      '/azure',
      '/azure/blog/x',
      '/aws',
    ]);
  });

  it('passes an already-unique list through unchanged', () => {
    expect(dedupeRoutes(['/a', '/b'])).toEqual(['/a', '/b']);
    expect(dedupeRoutes([])).toEqual([]);
  });
});

describe('sitemapRoutes', () => {
  const routes = [
    '/',
    '/azure',
    '/azure/frameworks',
    '/aws/frameworks',
    '/aws/frameworks/x',
    '/azure/blog',
  ];

  it('drops a section page the manifest counts as empty, and nothing else', () => {
    const manifest = {
      sections: {
        azure: { frameworks: 0 },
        aws: { frameworks: 2 },
        _unattributed: { frameworks: 0 },
      },
    };
    expect(sitemapRoutes(routes, manifest)).toEqual({
      kept: ['/', '/azure', '/aws/frameworks', '/aws/frameworks/x', '/azure/blog'],
      dropped: ['/azure/frameworks'],
    });
  });

  it('trusts no zero while an unattributed item of that section exists', () => {
    const manifest = {
      sections: { azure: { frameworks: 0 }, _unattributed: { frameworks: 1 } },
    };
    expect(sitemapRoutes(routes, manifest).dropped).toEqual([]);
  });

  it('drops nothing when the manifest has no sections or there is no manifest', () => {
    expect(sitemapRoutes(routes, { routes: [] })).toEqual({ kept: routes, dropped: [] });
    expect(sitemapRoutes(routes, null)).toEqual({ kept: routes, dropped: [] });
  });

  it('keeps a Docker article and drops Docker’s empty sections once the counts carry Docker (#776)', () => {
    // Until the manifest route's counts include Docker, `sections.docker` is
    // absent and nothing of Docker's is dropped (the case below).
    const manifest = {
      sections: {
        docker: { blog: 1, code: 0, 'coder-corner': 0 },
        _unattributed: { blog: 0, code: 0, 'coder-corner': 0 },
      },
    };
    const docker = [
      '/docker/blog',
      '/docker/blog/multi-stage-builds',
      '/docker/code',
      '/docker/coder-corner',
    ];
    expect(sitemapRoutes(docker, manifest)).toEqual({
      kept: ['/docker/blog', '/docker/blog/multi-stage-builds'],
      dropped: ['/docker/code', '/docker/coder-corner'],
    });
    expect(sitemapRoutes(docker, { sections: { azure: { blog: 0 } } }).dropped).toEqual([]);
  });

  it('never drops a detail route or a section it has no count for', () => {
    const manifest = { sections: { azure: { frameworks: 0 } } };
    expect(sitemapRoutes(['/azure/frameworks/x', '/azure/code'], manifest).dropped).toEqual([]);
  });

  /**
   * Part 3 of issue #373. The rule is unchanged — it never named a section —
   * so what these pin is that the counts the manifest route now carries for
   * blog, coder-corner, code and the two audio routes actually reach it, and
   * that the pages left out of the count are left in the sitemap.
   */
  describe('the sections beyond frameworks', () => {
    const manifest = {
      sections: {
        azure: {
          blog: 21,
          frameworks: 0,
          'coder-corner': 0,
          code: 0,
          audio: 0,
          'audio-architecture': 0,
        },
        gcp: {
          blog: 0,
          frameworks: 0,
          'coder-corner': 0,
          code: 0,
          audio: 0,
          'audio-architecture': 0,
        },
        _unattributed: {
          blog: 0,
          frameworks: 0,
          'coder-corner': 0,
          code: 0,
          audio: 0,
          'audio-architecture': 0,
        },
      },
    };

    it('drops an empty blog, coder-corner, code or audio page', () => {
      expect(
        sitemapRoutes(
          [
            '/azure/blog',
            '/gcp/blog',
            '/gcp/coder-corner',
            '/gcp/code',
            '/gcp/audio',
            '/gcp/audio-architecture',
          ],
          manifest
        )
      ).toEqual({
        kept: ['/azure/blog'],
        dropped: [
          '/gcp/blog',
          '/gcp/coder-corner',
          '/gcp/code',
          '/gcp/audio',
          '/gcp/audio-architecture',
        ],
      });
    });

    it('leaves the pages this manifest has no counts for', () => {
      // `/tools/*` are Coming Soon by configuration and `templates` is not a
      // provider, so its submission forms have no counts at all. The
      // architecture route is here because THIS fixture predates the
      // `architecture-designs` counts — a section absent from the map must read
      // as "no count", never as zero.
      const untouched = [
        '/tools/migration',
        '/gcp/architecture-designs',
        '/templates/blog',
        '/templates/coder-corner',
      ];
      expect(sitemapRoutes(untouched, manifest).dropped).toEqual([]);
    });

    it('still trusts no zero for a section with an unattributed item', () => {
      const withStray = {
        sections: {
          ...manifest.sections,
          _unattributed: { ...manifest.sections._unattributed, blog: 1 },
        },
      };
      expect(sitemapRoutes(['/gcp/blog', '/gcp/audio'], withStray).dropped).toEqual(['/gcp/audio']);
    });
  });

  /**
   * The architecture pages, which the API count alone cannot speak for (#373).
   *
   * Every one of them renders a hardcoded blueprint list as well as the API's
   * documents, so a zero from the manifest is true of all five and right about
   * only the ones whose list is empty. These pin the extra conjunct that tells
   * them apart.
   */
  describe('a section whose page renders items of its own', () => {
    const manifest = {
      sections: {
        aws: { 'architecture-designs': 0 },
        azure: { 'architecture-designs': 1 },
        vmware: { 'architecture-designs': 0 },
        _unattributed: { 'architecture-designs': 0 },
      },
    };
    const routes = [
      '/aws/architecture-designs',
      '/azure/architecture-designs',
      '/vmware/architecture-designs',
    ];

    it('keeps a page with no API documents but blueprints of its own', () => {
      const staticItems = {
        '/aws/architecture-designs': 6,
        '/azure/architecture-designs': 6,
        '/vmware/architecture-designs': 0,
      };
      expect(sitemapRoutes(routes, manifest, staticItems)).toEqual({
        kept: ['/aws/architecture-designs', '/azure/architecture-designs'],
        dropped: ['/vmware/architecture-designs'],
      });
    });

    it('drops all of them when no page has blueprints — the pre-#373 shape', () => {
      // Without the static half this is what the counts alone would do, and it
      // is why the section was left uncounted until the blueprints became
      // readable: four working pages leaving the sitemap to fix one empty one.
      expect(sitemapRoutes(routes, manifest, {}).dropped).toEqual([
        '/aws/architecture-designs',
        '/vmware/architecture-designs',
      ]);
    });

    it('reads a missing or zero entry as no static content, and nothing else', () => {
      for (const absent of [undefined, 0, null]) {
        const staticItems = { '/vmware/architecture-designs': absent };
        expect(sitemapRoutes(routes, manifest, staticItems).dropped).toContain(
          '/vmware/architecture-designs'
        );
      }
    });
  });
});

/**
 * The blueprint counts the sitemap rule runs on, read from the real modules.
 *
 * These assert LITERAL counts rather than each module's own length, on purpose:
 * an expectation derived from the thing under test passes however the thing
 * changes. `/vmware/architecture-designs` leaves the sitemap because its module
 * is empty, so "empty" is the fact that needs an independent witness.
 */
describe('staticSectionItems', () => {
  const PAGES = join(FRONTEND_ROOT, 'src', 'pages');

  it('counts every provider architecture page, VMware at zero', async () => {
    expect(await staticSectionItems(PAGES)).toEqual({
      '/aws/architecture-designs': 6,
      '/azure/architecture-designs': 7,
      '/finops/architecture-designs': 6,
      '/gcp/architecture-designs': 6,
      '/vmware/architecture-designs': 0,
    });
  });

  it('answers nothing for a directory tree that does not exist', async () => {
    expect(await staticSectionItems(join(PAGES, 'no-such-directory'))).toEqual({});
  });
});

describe('seedFor: the one entry a route is handed (ADR 0040 added the interview keys)', () => {
  const manifest = {
    data: {
      'article:my-post': { slug: 'my-post' },
      'interviews:list': [{ slug: 'first-one' }],
      'interview:first-one': { slug: 'first-one', qa: [] },
      'architecture:hub-and-spoke': { slug: 'hub-and-spoke', type: 'architecture' },
    },
  };

  it('keys an article page, the interview list, one interview and the Azure landing page as usePublicData does', () => {
    expect(seedKeyFor('/aws/blog/my-post')).toBe('article:my-post');
    expect(seedKeyFor('/azure/interviews')).toBe('interviews:list');
    expect(seedKeyFor('/azure/interviews/first-one')).toBe('interview:first-one');
    expect(seedKeyFor('/azure')).toBe('interviews:list');
    expect(seedKeyFor('/certifications')).toBe('certifications:snapshot');
    // A design page, whatever its provider (#1628).
    expect(seedKeyFor('/azure/architecture-designs/hub-and-spoke')).toBe(
      'architecture:hub-and-spoke'
    );
    expect(seedKeyFor('/vmware/architecture-designs/estate')).toBe('architecture:estate');
    for (const route of [
      '/',
      '/aws',
      '/azure/blog',
      '/azure/frameworks',
      '/aws/interviews',
      '/azure/interviews/a/b',
      '/azure/architecture-designs',
      '/azure/architecture-designs/a/b',
    ]) {
      expect(seedKeyFor(route), route).toBeNull();
    }
  });

  it('hands over only that entry, and nothing for a route whose key the manifest lacks', () => {
    expect(seedFor(manifest, '/azure/interviews/first-one')).toEqual({
      'interview:first-one': { slug: 'first-one', qa: [] },
    });
    expect(seedFor(manifest, '/azure')).toEqual({ 'interviews:list': [{ slug: 'first-one' }] });
    expect(seedFor(manifest, '/azure/interviews/second-one')).toBeNull();
    expect(seedFor(manifest, '/azure/architecture-designs/hub-and-spoke')).toEqual({
      'architecture:hub-and-spoke': { slug: 'hub-and-spoke', type: 'architecture' },
    });
    // A built-in design the manifest does not carry fetches in the browser.
    expect(seedFor(manifest, '/aws/architecture-designs/serverless-api')).toBeNull();
  });

  it('hands the Certifications page its list from the manifest, and no other page', () => {
    const list = { publishedAt: '2026-12-26', items: [{ id: 'example', display: true }] };
    const withList = { data: { ...manifest.data, 'certifications:snapshot': list } };
    expect(seedFor(withList, '/certifications')).toEqual({ 'certifications:snapshot': list });
    expect(seedFor(withList, '/about')).toBeNull();
    expect(seedFor(withList, '/speaking')).toBeNull();
    // A manifest written before the list travelled in it: the page is built
    // in its loading state and reads the list in the browser.
    expect(seedFor(manifest, '/certifications')).toBeNull();
    expect(seedFor(manifest, '/azure/frameworks')).toBeNull();
    expect(seedFor(null, '/azure')).toBeNull();
  });
});

describe('the Speaking page seed: the talks, from the data file the deploy writes', () => {
  const dataDir = () => mkdtempSync(join(tmpdir(), 'speaking-seed-'));
  const BUILD_TIME = new Date('2026-06-15T08:00:00.000Z');
  const given = { id: 'a', name: 'Example Conf 2026', date: '2026-03-12', display: true };
  const proposed = {
    id: 'b',
    name: 'Proposed Only Conf',
    date: '2026-10-01',
    status: 'proposed',
    display: true,
  };
  const doc = {
    items: [given, proposed, { id: 'c', sessionizeId: 7, display: false }],
    publishedAt: '2026-06-01T10:00:00.000Z',
    meta: null,
  };

  const SEEDED_KEYS = ['items', 'publishedAt', 'generatedAt'];

  it('keys the page as it reads its list', () => {
    expect(seedKeyFor('/speaking')).toBe('speaking:snapshot');
  });

  it('gives no seed, and does not throw, when there is no data file', () => {
    expect(readSpeakingSeed(dataDir(), BUILD_TIME)).toBeNull();
    expect(readSpeakingSeed(join(dataDir(), 'no-such-folder'), BUILD_TIME)).toBeNull();
    expect(seedFor(null, '/speaking', null)).toBeNull();
  });

  it.each([
    ['is not JSON', '<!doctype html><p>not found</p>'],
    ['has no list of items', JSON.stringify({ generatedAt: '2026-06-01T10:00:00.000Z' })],
    ['holds its items as something other than a list', JSON.stringify({ items: 'none' })],
    ['is the word null', 'null'],
  ])('gives no seed, and does not throw, when the file %s', (_, content) => {
    const dir = dataDir();
    writeFileSync(join(dir, 'speakerevents.json'), content);
    expect(readSpeakingSeed(dir, BUILD_TIME)).toBeNull();
  });

  it('hands the page the file with only the rows it shows, and the day of the build beside it', () => {
    const dir = dataDir();
    writeFileSync(join(dir, 'speakerevents.json'), JSON.stringify(doc));
    const fileSeeds = readSpeakingSeed(dir, BUILD_TIME);
    expect(fileSeeds['speaking:builtOn']).toBe('2026-06-15');
    const seeded = fileSeeds['speaking:snapshot'];
    expect(seeded.items.map((item) => item.id)).toEqual([given.id]);
    // Only the list and its dates: no profile, no counts, no other field.
    expect(Object.keys(seeded).every((key) => SEEDED_KEYS.includes(key))).toBe(true);
    // A proposal's name must not reach the page's source through the seed.
    expect(JSON.stringify(fileSeeds)).not.toContain('Proposed Only Conf');
    // With or without a content manifest, and to this page only.
    expect(seedFor(null, '/speaking', fileSeeds)).toEqual(fileSeeds);
    expect(seedFor({ data: {} }, '/speaking', fileSeeds)).toEqual(fileSeeds);
    expect(seedFor(null, '/about', fileSeeds)).toBeNull();
    expect(seedFor(null, '/azure', fileSeeds)).toBeNull();
  });

  it('takes the talks from the content manifest when there is no data file', () => {
    const manifest = { data: { 'speaking:snapshot': doc } };
    const seeds = readSpeakingSeed(dataDir(), BUILD_TIME, manifest);
    expect(seeds['speaking:builtOn']).toBe('2026-06-15');
    expect(seeds['speaking:snapshot'].items.map((item) => item.id)).toEqual([given.id]);
    // The page is handed the list the build cut down, not the manifest's own copy.
    const handed = seedFor(manifest, '/speaking', seeds);
    expect(handed).toEqual(seeds);
    expect(JSON.stringify(handed)).not.toContain('Proposed Only Conf');
  });

  it('prefers the data file to the manifest, and gives no seed when the manifest has no usable list', () => {
    const dir = dataDir();
    writeFileSync(join(dir, 'speakerevents.json'), JSON.stringify({ items: [] }));
    const manifest = { data: { 'speaking:snapshot': doc } };
    expect(readSpeakingSeed(dir, BUILD_TIME, manifest)['speaking:snapshot'].items).toEqual([]);
    expect(readSpeakingSeed(dataDir(), BUILD_TIME, { data: {} })).toBeNull();
    expect(
      readSpeakingSeed(dataDir(), BUILD_TIME, { data: { 'speaking:snapshot': { items: 'none' } } })
    ).toBeNull();
    expect(readSpeakingSeed(dataDir(), BUILD_TIME, null)).toBeNull();
  });

  it("never hands the page the manifest's own copy of the list", () => {
    const manifest = { data: { 'speaking:snapshot': doc } };
    // No seed was prepared (a caller left it out, or the list was unusable).
    expect(seedFor(manifest, '/speaking')).toBeNull();
    expect(seedFor(manifest, '/speaking', null)).toBeNull();
    const broken = { data: { 'speaking:snapshot': { items: 'none', other: 'raw' } } };
    expect(
      seedFor(broken, '/speaking', readSpeakingSeed(dataDir(), BUILD_TIME, broken))
    ).toBeNull();
  });

  it('pre-renders the page and lists it in the sitemap', () => {
    expect(prerenderRoutes()).toContain('/speaking');
    expect(sitemapEntries(['/speaking'], null).kept).toContain('/speaking');
  });
});

describe('outputPathFor: every page lands inside the build folder', () => {
  const dist = '/tmp/build/dist';

  // Expected paths use the platform's separator, as outputPathFor does (join),
  // so the exact path is checked on Windows as well as Linux (#1915).
  const at = (...parts) => join(dist, ...parts, 'index.html');

  it('writes a route to its folder index, and the home page to the root index', () => {
    expect(outputPathFor(dist, '/')).toBe(at());
    expect(outputPathFor(dist, '/azure/blog/a-post')).toBe(at('azure', 'blog', 'a-post'));
    expect(outputPathFor(dist, '/azure/blog/mixed-Case--6chars/')).toBe(
      at('azure', 'blog', 'mixed-Case--6chars')
    );
  });

  it('keeps a folder whose name only starts with two dots', () => {
    expect(outputPathFor(dist, '/notes/..hidden')).toBe(at('notes', '..hidden'));
    expect(outputPathFor(dist, '/..notes')).toBe(at('..notes'));
  });

  it('refuses a route that would write outside it', () => {
    for (const route of ['/azure/blog/../../../etc', '/..', '/azure/../../outside']) {
      expect(() => outputPathFor(dist, route), route).toThrow(/outside the build folder/);
    }
  });
});
