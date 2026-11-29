/**
 * The second sidebar: the open Page's Tabs, beside the rail.
 *
 * It lists what the Page's own `tabs.js` declares (config/adminTabs.js), as
 * links to `?tab=<id>` that keep the Page's other parameters. While it is on
 * screen the in-page tab bar (HubTabs) is hidden at the same width, so the
 * tabs are listed once. On a phone this sidebar is not drawn and the in-page
 * bar stays.
 *
 * Links with `aria-current`, not `role="tab"`: choosing one changes the
 * address, and the panel it fills is the Page's own. The Page still labels
 * its panel from its tab bar, which stays in the document for that.
 */
import React from 'react';
import { Link, useLocation } from 'react-router';
import { ChevronLeft } from 'lucide-react';
import { activeTabForPage, tabSearch, tabsForPage } from '@/config/adminTabs';

/**
 * Tells HubTabs which tab list the shell is showing in the sidebar, or null
 * when it is showing none (a phone, a Page without tabs, the sidebar closed).
 */
export const SidebarTabsContext = React.createContext(null);

/**
 * @param {object} props
 * @param {{ id: string, label: string, to: string, icon: React.ComponentType }} props.page the open Page's registry entry
 * @param {() => void} props.onBack closes this sidebar
 */
export default function TabSidebar({ page, onBack }) {
  const { search } = useLocation();
  const tabs = tabsForPage(page.id);
  const active = activeTabForPage(page.id, new URLSearchParams(search).get('tab'));
  const Icon = page.icon;

  return (
    <aside
      aria-label={`${page.label} tabs`}
      className="sticky top-0 hidden h-dvh w-52 shrink-0 flex-col border-r border-border bg-card md:flex"
    >
      <div className="flex h-12 shrink-0 items-center gap-2 border-b border-border px-3">
        <button
          type="button"
          onClick={onBack}
          className="flex items-center gap-1 rounded-md px-1.5 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none"
        >
          <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Back
        </button>
      </div>
      <div className="flex shrink-0 items-center gap-2 px-4 pt-4 pb-2">
        {Icon && <Icon className="h-4 w-4 shrink-0 text-foreground" aria-hidden="true" />}
        <p className="mb-0 truncate text-sm font-semibold text-foreground">{page.label}</p>
      </div>
      <nav aria-label="Tabs" className="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
        <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
          {tabs.map((tab) => {
            const selected = tab.id === active;
            return (
              <li key={tab.id}>
                <Link
                  to={{ pathname: page.to, search: tabSearch(search, tab.id) }}
                  aria-current={selected ? 'page' : undefined}
                  className={`block truncate rounded-md px-3 py-2 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none ${
                    selected
                      ? 'bg-muted font-medium text-foreground'
                      : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                  }`}
                >
                  {tab.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </aside>
  );
}
