/**
 * What the site's menus hold, and which entry is open for an address.
 * Drawn by SiteNav.jsx (the side bar and the phone's tabs) and Header.jsx
 * (a section's own pages).
 */
import { routes, staticRoutes } from '@/lib/routeFactory';
import { providersWithLabs } from '@/data/labs/catalogue';
import { withContent } from '@/data/sectionContent';

/** `pathname` is `prefix`, or an address under it. */
function under(pathname, prefix) {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

/**
 * The five places of the side bar. They are the same five on every page, so
 * the menu never moves under a reader's hand; a provider's own pages are in
 * its hub menu.
 *
 * Designs and Articles each open a page of their own, which lists every
 * design or every article across providers. Until 2026-12-30 they opened the
 * home page at that part.
 */
export const SITE_PLACES = Object.freeze([
  { id: 'designs', label: 'Designs', path: staticRoutes.designs },
  { id: 'learn', label: 'Learn', path: staticRoutes.education },
  { id: 'articles', label: 'Articles', path: staticRoutes.articles },
  { id: 'tools', label: 'Tools', path: staticRoutes.tools },
  { id: 'about', label: 'About', path: staticRoutes.about },
]);

/** The place each page of a provider belongs to, by the first part of its address after the provider. */
const PROVIDER_PAGE_PLACES = Object.freeze({
  blog: 'articles',
  news: 'articles',
  rss: 'articles',
  audio: 'articles',
  'audio-architecture': 'articles',
  interviews: 'articles',
  'coder-corner': 'articles',
  education: 'learn',
  labs: 'learn',
  tools: 'tools',
});

/** The places with a page of their own outside any provider, by that page's address. */
const OWN_PAGE_PLACES = Object.freeze([
  [staticRoutes.designs, 'designs'],
  // Frameworks are things to build from, as a provider's own are below.
  [staticRoutes.frameworks, 'designs'],
  [staticRoutes.education, 'learn'],
  [staticRoutes.articles, 'articles'],
  [staticRoutes.tools, 'tools'],
]);

/**
 * The place that holds an address, or null (the home page, a legal page).
 * A provider's landing page, designs, frameworks, code and modules are all
 * Designs: things to build from.
 */
export function placeFor(pathname, provider) {
  if (provider) {
    const page = pathname.split('/')[2] ?? '';
    return Object.hasOwn(PROVIDER_PAGE_PLACES, page) ? PROVIDER_PAGE_PLACES[page] : 'designs';
  }
  const place = OWN_PAGE_PLACES.find(([path]) => under(pathname, path));
  if (place) return place[1];
  const about = [staticRoutes.about, staticRoutes.speaking, staticRoutes.certifications];
  return about.some((path) => under(pathname, path)) ? 'about' : null;
}

/** The pages beside About and beside Learn, shown at the top of each of them. */
const SECTION_PAGES = Object.freeze({
  about: {
    label: 'About',
    items: [
      { label: 'About', path: staticRoutes.about, exact: true },
      { label: 'Speaking', path: staticRoutes.speaking },
      { label: 'Certifications', path: staticRoutes.certifications },
    ],
  },
  learn: {
    label: 'Learn',
    items: [
      { label: 'Learn any cloud', path: staticRoutes.education, exact: true },
      { label: 'Browser labs', path: staticRoutes.labs },
    ],
  },
});

/** The menu at the top of a page that belongs to no provider, or null. */
export function sectionPagesFor(pathname) {
  return SECTION_PAGES[placeFor(pathname, null)] ?? null;
}

// The three links between Blogs and Learn on a cloud hub (AWS, Azure,
// Google Cloud, VMware).
function cloudHubLinks(provider) {
  return [
    {
      label: 'Architecture',
      path: routes.architectureDesigns(provider),
      section: 'architecture',
    },
    { label: 'Podcast', path: routes.audioArchitecture(provider), section: 'podcast' },
    { label: 'Frameworks', path: routes.frameworks(provider), section: 'frameworks' },
  ];
}

// A tool hub's Code link, its own middle link, then Tools. GitHub has no
// Tools link: its tools are planned, not built, and are listed on the Tools
// page (`/tools`) under "Planned".
function toolHubLinks(provider, middle, { tools = true } = {}) {
  return [
    { label: 'Code', path: routes.code(provider), section: 'code' },
    middle,
    ...(tools ? [{ label: 'Tools', path: routes.tools(provider), section: 'tools' }] : []),
  ];
}

// The links between Blogs and Learn, per hub.
const HUB_MIDDLE_LINKS = {
  aws: cloudHubLinks,
  azure: cloudHubLinks,
  gcp: cloudHubLinks,
  vmware: cloudHubLinks,
  finops: () => [
    {
      label: 'Architecture',
      path: routes.architectureDesigns('finops'),
      section: 'architecture',
    },
    { label: 'FOCUS', path: routes.focus('finops'), section: 'focus' },
    { label: 'Frameworks', path: routes.frameworks('finops'), section: 'frameworks' },
  ],
  github: () =>
    toolHubLinks(
      'github',
      { label: 'Workflows', path: routes.workflows('github'), section: 'workflows' },
      { tools: false }
    ),
  terraform: () =>
    toolHubLinks('terraform', {
      label: 'Modules',
      path: routes.modules('terraform'),
      section: 'modules',
    }),
  docker: () =>
    toolHubLinks('docker', {
      label: 'Sandboxes',
      path: routes.sandboxes('docker'),
      section: 'sandboxes',
    }),
  ansible: () =>
    toolHubLinks('ansible', {
      label: 'Podcast',
      path: routes.audioArchitecture('ansible'),
      section: 'podcast',
    }),
};

/**
 * A provider hub's own menu: its landing page first, then its pages. A
 * section with nothing published (Blogs, Architecture, Podcast, Frameworks,
 * Code) is left out until it has something, and so is a page that only says
 * its content is coming (Docker's Tools): data/sectionContent.js.
 */
export function getHubNavItems(provider) {
  // Labs only for a provider that has a lab. The labs list of a provider with
  // none (FinOps and GitHub today) is not a page the site builds, so since
  // #1613 its address answers 404.
  const labs = providersWithLabs().includes(provider)
    ? [{ label: 'Labs', path: routes.labs(provider), section: 'labs' }]
    : [];
  return withContent([
    { label: 'Overview', path: routes.landing(provider), exact: true },
    { label: 'News', path: routes.rss(provider), section: 'news' },
    { label: 'Blogs', path: routes.blog(provider), section: 'blog' },
    ...(Object.hasOwn(HUB_MIDDLE_LINKS, provider) ? HUB_MIDDLE_LINKS[provider](provider) : []),
    { label: 'Learn', path: routes.education(provider), section: 'learn' },
    ...labs,
  ]);
}

function isProviderLabsRoute(pathname, provider) {
  return under(pathname, routes.labs(provider)) || under(pathname, `/${provider}/labs`);
}

/** Whether a menu entry is the page that is open, or holds it. */
export function isNavItemActive(item, pathname, provider) {
  if (item.exact) return pathname === item.path;
  if (!provider) return under(pathname, item.path);

  const onLabsRoute = isProviderLabsRoute(pathname, provider);
  const sectionMatchers = {
    labs: () => onLabsRoute,
    learn: () => !onLabsRoute && under(pathname, routes.education(provider)),
    // `routes.rss` is the news page, `/<provider>/news`; one news item is
    // under it at `/<provider>/news/<slug>`.
    news: () => under(pathname, routes.rss(provider)),
    architecture: () =>
      under(pathname, routes.architectureDesigns(provider)) ||
      pathname === `/${provider}/architectures`,
    podcast: () => pathname === routes.audio(provider),
  };

  const matcher = sectionMatchers[item.section];
  return matcher ? matcher() : under(pathname, item.path);
}

/** `aria-current` for a link: the page itself, a section that holds it, or neither. */
export function currentFor(active, path, pathname) {
  if (!active) return undefined;
  return path === pathname ? 'page' : 'true';
}
