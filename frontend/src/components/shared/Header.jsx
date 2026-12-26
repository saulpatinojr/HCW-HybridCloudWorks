import React, { useState, useEffect } from 'react';
import { Link, useLocation } from 'react-router';
import { cn } from '@/lib/utils';
import { useProvider } from '@/context/ProviderContext';
import { routes, staticRoutes, parseRoute } from '@/lib/routeFactory';
import { SkipToMainContent } from '@/components/accessibility/SkipToMainContent';
import CommandPalette from '@/components/shared/CommandPalette';
// Adds nothing to the first download: the search palette above already
// brings the lab catalogue into the main bundle (through data/searchIndex.js).
import { providersWithLabs } from '@/data/labs/catalogue';
import { PROVIDER_DISPLAY_NAMES } from '@/components/shared/providerNames';

/**
 * Cross-provider Learn links retained as a named export for compatibility and
 * mobile fallback on non-provider pages.
 */
export const LEARN_MENU_ITEMS = Object.freeze([
  { label: 'Learn any cloud', path: staticRoutes.education },
  { label: 'Browser labs', path: staticRoutes.labs },
]);

// The names live in providerNames.js so a page can read them without loading
// the header; exported from here as before for the callers that import it here.
export { PROVIDER_DISPLAY_NAMES };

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
    // Exactly nine links on every hub, Azure included: the toolbar is a fixed grid
    // of nine 100 px slots and its divider must sit in the same place everywhere.
    // Azure's interviews are linked from its landing page, not from here: a tenth
    // link overflowed the toolbar at desktop widths (CodeRabbit, #1337).
    { label: 'Frameworks', path: routes.frameworks(provider), section: 'frameworks' },
  ];
}

// A tool hub's Code link, its own middle link, then Tools.
function toolHubLinks(provider, middle) {
  return [
    { label: 'Code', path: routes.code(provider), section: 'code' },
    middle,
    { label: 'Tools', path: routes.tools(provider), section: 'tools' },
  ];
}

// The links between Blogs and Learn, per hub. A provider not listed here
// gets only the four base links.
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
    toolHubLinks('github', {
      label: 'Workflows',
      path: routes.workflows('github'),
      section: 'workflows',
    }),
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
 * Symmetrical 9-slot primary navigation builder.
 *
 * Both the main landing page and every provider hub render exactly 9 columns
 * (`repeat(9, 100px)`) inside `<nav aria-label="Primary">`, followed by the
 * divider, `About` / `Speaking` / `Certifications`, and `Search... ⌘K`. Switching between the main
 * landing page and any provider—or from one provider to another—keeps every
 * pill in the exact same pixel position; only the theme color and labels change.
 */
export function getPrimaryNavItems(currentProvider) {
  if (!currentProvider) {
    return [
      { label: 'Azure', path: routes.landing('azure') },
      { label: 'AWS', path: routes.landing('aws') },
      { label: 'Google Cloud', path: routes.landing('gcp') },
      { label: 'VMware', path: routes.landing('vmware') },
      { label: 'GitHub', path: routes.landing('github') },
      { label: 'FinOps', path: routes.landing('finops') },
      { label: 'Terraform', path: routes.landing('terraform') },
      { label: 'Docker', path: routes.landing('docker') },
      { label: 'Ansible', path: routes.landing('ansible') },
    ];
  }

  const baseLinks = [
    { label: 'Home', path: staticRoutes.home, exact: true },
    {
      label: PROVIDER_DISPLAY_NAMES[currentProvider] || currentProvider.toUpperCase(),
      path: routes.landing(currentProvider),
      exact: true,
    },
    { label: 'News', path: routes.rss(currentProvider), section: 'news' },
    { label: 'Blogs', path: routes.blog(currentProvider), section: 'blog' },
  ];

  // Labs only for a provider that has a lab. The labs list of a provider with
  // none (FinOps and GitHub today) is not a page the site builds, so since
  // #1613 its address answers 404. Its slot stays empty: the grid below is
  // nine fixed columns, so every other link keeps its place.
  const tailLinks = [
    { label: 'Learn', path: routes.education(currentProvider), section: 'learn' },
    ...(providersWithLabs().includes(currentProvider)
      ? [{ label: 'Labs', path: routes.labs(currentProvider), section: 'labs' }]
      : []),
  ];

  if (!Object.hasOwn(HUB_MIDDLE_LINKS, currentProvider)) return baseLinks;
  return [...baseLinks, ...HUB_MIDDLE_LINKS[currentProvider](currentProvider), ...tailLinks];
}

function matchesPrefix(pathname, prefix) {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

function isProviderLabsRoute(pathname, provider) {
  return (
    matchesPrefix(pathname, routes.labs(provider)) || matchesPrefix(pathname, `/${provider}/labs`)
  );
}

function isNavItemActive(item, pathname, currentProvider) {
  if (item.exact) return pathname === item.path;
  if (!currentProvider) return matchesPrefix(pathname, item.path);

  const onLabsRoute = isProviderLabsRoute(pathname, currentProvider);
  const sectionMatchers = {
    labs: () => onLabsRoute,
    learn: () => !onLabsRoute && matchesPrefix(pathname, routes.education(currentProvider)),
    // `routes.rss` is the news page, `/<provider>/news`; one news item is
    // under it at `/<provider>/news/<slug>`.
    news: () => matchesPrefix(pathname, routes.rss(currentProvider)),
    architecture: () =>
      matchesPrefix(pathname, routes.architectureDesigns(currentProvider)) ||
      pathname === `/${currentProvider}/architectures`,
    podcast: () => pathname === routes.audio(currentProvider),
  };

  const matcher = sectionMatchers[item.section];
  return matcher ? matcher() : matchesPrefix(pathname, item.path);
}

export default function Header() {
  const location = useLocation();
  const contextProvider = useProvider();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const handleScroll = () => setScrolled(window.scrollY > 20);
    const handleKeyDown = (event) => {
      if (event.key === 'Escape' && mobileMenuOpen) setMobileMenuOpen(false);
    };

    window.addEventListener('scroll', handleScroll);
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('scroll', handleScroll);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [mobileMenuOpen]);

  // Parse route info for provider context (handles both ProviderLayout routes
  // and static provider routes like /docker/sandboxes or /terraform/tools).
  const routeInfo = parseRoute(location.pathname);
  const currentProvider = routeInfo?.provider || contextProvider || null;

  const sharedLinks = [
    { label: 'About', path: staticRoutes.about },
    { label: 'Speaking', path: staticRoutes.speaking },
    { label: 'Certifications', path: staticRoutes.certifications },
  ];

  const hubLinks = getPrimaryNavItems(currentProvider);

  return (
    <header
      className={cn(
        'sticky top-0 z-50 border-b border-glass-border h-16 transition-all duration-300',
        scrolled && 'shadow-(--shadow-sm)'
      )}
    >
      <SkipToMainContent href="#main-content" />
      <div className="max-w-[1400px] mx-auto h-full px-4 md:px-8 flex items-center justify-between lg:justify-center">
        {/* Symmetrical Centered Desktop Toolbar */}
        <div className="hidden lg:flex items-center justify-center gap-3">
          <nav
            aria-label="Primary"
            className="grid gap-1.5 items-center"
            style={{
              gridTemplateColumns: 'repeat(9, 100px)',
            }}
          >
            {hubLinks.map((item, index) => {
              const active = isNavItemActive(item, location.pathname, currentProvider);
              return (
                <Link
                  key={item.path}
                  to={item.path}
                  style={{ gridColumn: index + 1 }}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'text-[11px] font-semibold uppercase tracking-wide transition-colors px-2.5 py-2 rounded-full border whitespace-nowrap inline-flex items-center justify-center w-full text-center',
                    active
                      ? 'text-(--dark-gray) dark:text-(--light-gray) bg-secondary/15 border-secondary/40 shadow-2xs'
                      : 'text-slate-600 dark:text-slate-400 border-transparent hover:text-(--dark-gray) dark:hover:text-(--light-gray) hover:bg-secondary/15 hover:border-secondary/40'
                  )}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>

          {/* Divider - identical position on landing and every provider hub */}
          <div className="h-6 w-px bg-slate-300 dark:bg-slate-800 shrink-0" />

          {/* Secondary Nav (About / Speaking / Certifications) - fixed 3-column grid */}
          <nav
            aria-label="Secondary"
            className="grid gap-1.5 items-center"
            style={{
              // Each as wide as its label needs, so three entries cost the bar as
              // little room as they can.
              gridTemplateColumns: '60px 80px 122px',
            }}
          >
            {sharedLinks.map((item, index) => (
              <Link
                key={item.path}
                to={item.path}
                style={{ gridColumn: index + 1 }}
                aria-current={location.pathname === item.path ? 'page' : undefined}
                className={cn(
                  'text-[11px] font-semibold uppercase tracking-wide transition-colors px-2 py-2 rounded-full border whitespace-nowrap inline-flex items-center justify-center w-full text-center',
                  location.pathname === item.path
                    ? 'text-(--dark-gray) dark:text-(--light-gray) bg-secondary/15 border-secondary/40 shadow-2xs'
                    : 'text-slate-600 dark:text-slate-400 border-transparent hover:text-(--dark-gray) dark:hover:text-(--light-gray) hover:bg-secondary/15 hover:border-secondary/40'
                )}
              >
                {item.label}
              </Link>
            ))}
          </nav>

          {/* Divider - identical position before Search */}
          <div className="h-6 w-px bg-slate-300 dark:bg-slate-800 shrink-0" />

          {/* Search Trigger Button (Desktop) */}
          <button
            type="button"
            onClick={() => setCommandPaletteOpen(true)}
            aria-label="Search site (Cmd+K)"
            className="inline-flex items-center justify-between gap-2 2xl:w-36 px-3 py-1.5 rounded-full border border-slate-200 dark:border-slate-800 bg-slate-100/70 dark:bg-slate-800/60 text-muted-foreground hover:text-foreground transition-all text-xs cursor-pointer hover:border-slate-300 dark:hover:border-slate-700 shrink-0"
          >
            <span className="inline-flex items-center gap-1.5">
              <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                search
              </span>
              {/* The word is shown only on a wide screen (1536px and up).
                  Below that the bar has no room for it since the menu
                  gained a third entry (2026-12-26); the icon, the ⌘K hint
                  and the button's name still say what it is. */}
              <span className="hidden 2xl:inline font-medium">Search...</span>
            </span>
            <kbd className="inline-flex items-center px-1.5 py-0.5 text-xs font-mono rounded bg-muted border border-border text-muted-foreground">
              ⌘K
            </kbd>
          </button>
        </div>

        {/* Tablet & Mobile Controls (< lg) */}
        <div className="flex lg:hidden items-center justify-between w-full gap-2">
          <Link
            to={staticRoutes.home}
            className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200 px-3 py-1.5 rounded-full border border-slate-200 dark:border-slate-800"
          >
            HybridCloudWorks
          </Link>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setCommandPaletteOpen(true)}
              aria-label="Search"
              className="text-slate-700 dark:text-slate-300 h-10 w-10 inline-flex items-center justify-center rounded-lg hover:bg-slate-200/60 dark:hover:bg-slate-800/60 transition-colors"
            >
              <span className="material-symbols-outlined text-lg">search</span>
            </button>

            <button
              className="text-slate-900 dark:text-white h-11 w-11 inline-flex items-center justify-center rounded-md hover:bg-slate-200/60 dark:hover:bg-slate-800/60 transition-colors"
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              aria-expanded={mobileMenuOpen}
              aria-controls="mobile-nav"
              aria-label="Toggle menu"
            >
              <span className="material-symbols-outlined">{mobileMenuOpen ? 'close' : 'menu'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Mobile Nav */}
      {mobileMenuOpen && (
        <nav
          id="mobile-nav"
          aria-label="Mobile"
          className="lg:hidden absolute left-0 right-0 top-16 max-h-[calc(100dvh-4rem)] overflow-y-auto overscroll-contain bg-background/98 backdrop-blur-xl border-b border-glass-border z-50 px-4 py-4 flex flex-col gap-1 *:shrink-0 shadow-xl"
        >
          {/* Mobile search trigger */}
          <button
            type="button"
            onClick={() => {
              setMobileMenuOpen(false);
              setCommandPaletteOpen(true);
            }}
            className="flex items-center gap-2 h-11 px-4 mb-1 rounded-lg text-sm font-medium bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 cursor-pointer"
          >
            <span className="material-symbols-outlined text-base">search</span>
            <span>Search blueprints, labs, certs...</span>
            <kbd className="ml-auto px-1.5 py-0.5 text-xs font-mono rounded bg-muted border border-border text-muted-foreground">
              ⌘K
            </kbd>
          </button>

          {hubLinks.map((item) => {
            const active = isNavItemActive(item, location.pathname, currentProvider);
            return (
              <Link
                key={item.path}
                to={item.path}
                className={cn(
                  'flex items-center h-11 px-4 rounded-lg text-sm font-bold uppercase tracking-wide',
                  active
                    ? 'bg-slate-200/70 dark:bg-slate-700/60 text-slate-900 dark:text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200/60 dark:hover:bg-slate-800/50 hover:text-slate-900 dark:hover:text-white'
                )}
                onClick={() => setMobileMenuOpen(false)}
              >
                {item.label}
              </Link>
            );
          })}

          {!currentProvider && (
            <div className="border-t border-slate-300 dark:border-slate-800 mt-2 pt-2">
              {LEARN_MENU_ITEMS.map((item) => (
                <Link
                  key={item.path}
                  to={item.path}
                  className="flex items-center h-11 px-4 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white text-sm transition-colors"
                  onClick={() => setMobileMenuOpen(false)}
                >
                  {item.label}
                </Link>
              ))}
            </div>
          )}

          <div className="border-t border-slate-300 dark:border-slate-800 mt-2 pt-2">
            {sharedLinks.map((item) => (
              <Link
                key={item.path}
                to={item.path}
                className="flex items-center h-11 px-4 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white text-sm transition-colors"
                onClick={() => setMobileMenuOpen(false)}
              >
                {item.label}
              </Link>
            ))}
          </div>
        </nav>
      )}

      {/* Global Command Palette Search Dialog */}
      <CommandPalette isOpen={commandPaletteOpen} onClose={() => setCommandPaletteOpen(false)} />
    </header>
  );
}
