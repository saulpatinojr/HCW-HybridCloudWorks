/**
 * HubTabs — the one tab bar every admin hub uses (#578: the Newsletter hub
 * standard), so the accessibility contract is written once:
 *
 *   - `role="tablist"` with a label; each tab is `role="tab"` with an `id`,
 *     `aria-selected` and `aria-controls` pointing at the panel;
 *   - the content is one `role="tabpanel"` labelled by the selected tab;
 *   - roving tabindex: only the selected tab is in the Tab order, and
 *     ArrowLeft/ArrowRight (wrapping), Home and End move focus and select.
 *
 * Selection is the caller's (usually `?tab=`), so the bar holds no state.
 *
 * Every tab is always on screen: a row that is too long wraps onto a second
 * line and never scrolls sideways, which hid the last tabs (Platform settings
 * did). The selected tab has a line under it and bold words, so it is told by
 * shape and weight, not by colour alone. A page's place among its neighbours
 * is the row of filled pills above (shell/BladePages.jsx); a line under a word
 * is always a part of the page you are on.
 */
import React, { useRef } from 'react';

/** The tab index a key moves to, or null for a key the pattern ignores. */
export function nextTabIndex(key, current, count) {
  if (key === 'ArrowRight') return (current + 1) % count;
  if (key === 'ArrowLeft') return (current - 1 + count) % count;
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  return null;
}

const LIST = 'flex flex-wrap gap-x-6 border-b border-border';
const TAB_BASE =
  'flex min-h-12 items-center border-b-4 py-2 text-left text-base transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary';
const TAB_SELECTED = 'border-primary font-semibold text-foreground';
const TAB_IDLE = 'border-transparent font-medium text-muted-foreground hover:text-foreground';

/** One tab. */
function HubTab({ tab, selected, tabRef, onKeyDown, onSelect, tabId, panelId }) {
  return (
    <button
      ref={tabRef}
      type="button"
      role="tab"
      id={tabId}
      aria-selected={selected}
      aria-controls={panelId}
      tabIndex={selected ? 0 : -1}
      onKeyDown={onKeyDown}
      onClick={() => onSelect(tab.id)}
      className={`${TAB_BASE} ${selected ? TAB_SELECTED : TAB_IDLE}`}
    >
      {tab.label}
    </button>
  );
}

/**
 * @param {object} props
 * @param {ReadonlyArray<{ id: string, label: React.ReactNode }>} props.tabs
 * @param {string} props.active the selected tab id
 * @param {(id: string) => void} props.onSelect
 * @param {string} props.idPrefix unique on the page, e.g. "integrations"
 * @param {string} props.label accessible name of the tab list
 * @param {React.ReactNode} props.children the selected tab's content
 */
export default function HubTabs({ tabs, active, onSelect, idPrefix, label, children }) {
  const tabRefs = useRef([]);
  const tabId = (id) => `${idPrefix}-tab-${id}`;
  const panelId = `${idPrefix}-tabpanel`;

  // Moves from the tab that has focus, not from `active`: a held arrow key
  // fires again before the parent re-renders, and counting from the stale
  // selection would stall focus one step along.
  const onKeyDown = (event, current) => {
    const next = nextTabIndex(event.key, current, tabs.length);
    if (next === null) return;
    event.preventDefault();
    onSelect(tabs[next].id);
    tabRefs.current[next]?.focus();
  };

  return (
    <>
      <div role="tablist" aria-label={label} className={LIST}>
        {tabs.map((tab, index) => (
          <HubTab
            key={tab.id}
            tab={tab}
            selected={active === tab.id}
            tabRef={(node) => {
              tabRefs.current[index] = node;
            }}
            onKeyDown={(event) => onKeyDown(event, index)}
            onSelect={onSelect}
            tabId={tabId(tab.id)}
            panelId={panelId}
          />
        ))}
      </div>
      <div id={panelId} role="tabpanel" aria-labelledby={tabId(active)}>
        {children}
      </div>
    </>
  );
}
