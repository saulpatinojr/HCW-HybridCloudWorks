/**
 * The second sidebar: the open Page's Tabs, beside the rail.
 *
 * It lists what the Page's own `tabs.js` declares (config/adminTabs.js).
 * While it is on screen the in-page tab bar (HubTabs) is hidden at the same
 * width, so the tabs are on screen once. On a phone this sidebar is not drawn
 * and the in-page bar stays.
 *
 * CHOOSING A TAB HERE IS CHOOSING IT ON THE PAGE. Each Page decides what
 * happens to the rest of its address when the tab changes (most drop an open
 * record; a few keep a profile, a zone or a group). So the sidebar does not
 * build an address itself: the Page's tab bar registers its own `onSelect`
 * with the shell (through SidebarTabsContext), and a press here calls it.
 *
 * BUTTONS, NOT LINKS, for the same reason. A link would need an `href`, and
 * any address written here would be the shell's guess at the Page's rule: it
 * was `?tab=<id>` alone, which silently dropped the zone or the group when a
 * tab was opened in a new browser tab. The Page's own tab bar is buttons too,
 * so nothing that worked before is lost. The current tab carries
 * `aria-current`; the panel is the Page's own, and the Page still labels it
 * from its tab bar, which stays in the document.
 */
import React from 'react';
import { useLocation, useNavigate } from 'react-router';
import { ChevronLeft } from 'lucide-react';
import { activeTabForPage, tabsForPage } from '@/config/adminTabs';

/**
 * What the shell tells HubTabs: the tab list its sidebar is showing, and
 * `registerSelect`, which HubTabs calls with its own `onSelect` (it returns
 * the function that withdraws it). Null when the sidebar is showing none (a
 * phone, a Page without tabs, the sidebar closed).
 *
 * @type {React.Context<{ tabs: ReadonlyArray<{ id: string }>, registerSelect: (onSelect: (id: string) => void) => () => void } | null>}
 */
export const SidebarTabsContext = React.createContext(null);

/**
 * @param {object} props
 * @param {{ id: string, label: string, to: string, icon: React.ComponentType }} props.page the open Page's registry entry
 * @param {{ current: ((id: string) => void) | null }} props.selectRef the Page's own tab handler
 * @param {() => void} props.onBack closes this sidebar
 */
export default function TabSidebar({ page, selectRef, onBack }) {
  const { search } = useLocation();
  const navigate = useNavigate();
  const tabs = tabsForPage(page.id);
  // The Page's own handler, or, in the moment before its tab bar has
  // registered one, the plain address every Page understands.
  const choose = (id) => {
    const select = selectRef?.current;
    if (select) select(id);
    else navigate({ pathname: page.to, search: `?tab=${encodeURIComponent(id)}` });
  };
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
                <button
                  type="button"
                  onClick={() => choose(tab.id)}
                  aria-current={selected ? 'page' : undefined}
                  className={`block w-full truncate rounded-md px-3 py-2 text-left text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none ${
                    selected
                      ? 'bg-muted font-medium text-foreground'
                      : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                  }`}
                >
                  {tab.label}
                </button>
              </li>
            );
          })}
        </ul>
      </nav>
    </aside>
  );
}
