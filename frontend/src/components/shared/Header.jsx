import React, { useState } from 'react';
import { Link, useLocation } from 'react-router';
import { useProvider } from '@/context/ProviderContext';
import { useCurrentInView } from '@/hooks/useCurrentInView';
import { parseRoute } from '@/lib/routeFactory';
import { SkipToMainContent } from '@/components/accessibility/SkipToMainContent';
import CommandPalette from '@/components/shared/CommandPalette';
import SiteNav, { SiteBar } from '@/components/shared/SiteNav';
import { PROVIDER_LABELS as PROVIDER_DISPLAY_NAMES } from '@/lib/providerRegistry';
import { currentFor, getHubNavItems, isNavItemActive, sectionPagesFor } from './siteNavItems';

// The names are the short names of the one provider list
// (lib/providerRegistry.js), which a page can read without loading the
// header; exported from here as before for the callers that import it here.
export { PROVIDER_DISPLAY_NAMES };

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
 * (SiteNav.jsx), and the row of pages this one belongs to. A provider's page
 * names no other provider: the logo in the menu is the way back to all nine.
 * The admin portal has its own shell and does not draw this.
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
        <div className="page-width pt-1 md:pt-4">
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
