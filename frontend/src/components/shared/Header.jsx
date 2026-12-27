import React, { useState } from 'react';
import { Link, useLocation } from 'react-router';
import { useProvider } from '@/context/ProviderContext';
import { useCurrentInView } from '@/hooks/useCurrentInView';
import { parseRoute, routes } from '@/lib/routeFactory';
import { PROVIDER_LOGOS } from '@/lib/providerLogos';
import { SkipToMainContent } from '@/components/accessibility/SkipToMainContent';
import CommandPalette from '@/components/shared/CommandPalette';
import SiteNav, { SiteBar } from '@/components/shared/SiteNav';
import { PROVIDER_DISPLAY_NAMES } from '@/components/shared/providerNames';
import { currentFor, getHubNavItems, isNavItemActive, sectionPagesFor } from './siteNavItems';

// The names live in providerNames.js so a page can read them without loading
// the header; exported from here as before for the callers that import it here.
export { PROVIDER_DISPLAY_NAMES };

/**
 * The nine platforms in one row, on every provider page: the way from one
 * hub to another. The logos are the light ones in both themes, because the
 * row is white in both. A logo has no words of its own here: the link's name
 * says which platform it is.
 */
function PlatformStrip({ provider, pathname }) {
  const row = useCurrentInView(pathname);
  return (
    <nav ref={row} aria-label="Platforms" className="site-platforms">
      {Object.entries(PROVIDER_DISPLAY_NAMES).map(([key, name]) => (
        <Link
          key={key}
          to={routes.landing(key)}
          aria-label={name}
          aria-current={currentFor(key === provider, routes.landing(key), pathname)}
        >
          <img src={PROVIDER_LOGOS[key].light} alt="" decoding="async" />
          <span>{name}</span>
        </Link>
      ))}
    </nav>
  );
}

/** The pages that belong together with this one: a hub's, or About's, or Learn's. */
function SubNav({ label, items, provider, pathname }) {
  const row = useCurrentInView(pathname);
  return (
    <nav ref={row} aria-label={label} className="site-subnav">
      {items.map((item) => (
        <Link
          key={item.path}
          to={item.path}
          aria-current={
            isNavItemActive(item, pathname, provider)
              ? currentFor(true, item.path, pathname)
              : undefined
          }
        >
          {item.label}
        </Link>
      ))}
    </nav>
  );
}

/**
 * The frame at the top of every public page: the skip link, the site's menu
 * (SiteNav.jsx), and the row of pages this one belongs to. The admin portal
 * has its own shell and does not draw this.
 */
export default function Header() {
  const { pathname } = useLocation();
  const contextProvider = useProvider();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const openPalette = () => setPaletteOpen(true);

  // Both ProviderLayout routes and static provider routes such as
  // /docker/sandboxes or /terraform/tools.
  const provider = parseRoute(pathname)?.provider || contextProvider || null;
  const section = provider ? null : sectionPagesFor(pathname);

  return (
    <header>
      <SkipToMainContent href="#main-content" />
      <SiteBar onSearch={openPalette} />
      <SiteNav pathname={pathname} provider={provider} onSearch={openPalette} />

      {provider && (
        <div className="page-width flex flex-col gap-2 pt-1 md:gap-4 md:pt-4">
          <PlatformStrip provider={provider} pathname={pathname} />
          <SubNav
            label={`${PROVIDER_DISPLAY_NAMES[provider] ?? provider} pages`}
            items={getHubNavItems(provider)}
            provider={provider}
            pathname={pathname}
          />
        </div>
      )}
      {section && (
        <div className="page-width pt-1 md:pt-4">
          <SubNav label={`${section.label} pages`} items={section.items} pathname={pathname} />
        </div>
      )}

      <CommandPalette isOpen={paletteOpen} onClose={() => setPaletteOpen(false)} />
    </header>
  );
}
