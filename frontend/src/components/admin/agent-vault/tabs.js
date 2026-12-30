/**
 * The Agent vault page's tabs (ADR 0057). Kept out of the page module so a
 * link builder elsewhere can import the ids without the lazily loaded page.
 */
import { navItemById } from '@/config/adminNav';

/** The page's route, from the nav registry. */
export const AGENT_VAULT_PATH = navItemById('agent-vault').to;

export const TABS = Object.freeze([
  { id: 'now', label: 'Now' },
  { id: 'activity', label: 'Activity' },
  { id: 'direction', label: 'Direction' },
  { id: 'controls', label: 'Controls' },
]);

export const DEFAULT_TAB = 'now';

const TAB_IDS = new Set(TABS.map((tab) => tab.id));

/** Words someone may type or link for a tab that has another id. */
export const MOVED_TABS = Object.freeze({
  notes: 'activity',
  write: 'direction',
  pause: 'controls',
});

/** The tab to show for a `?tab=` value: its own, where it moved, or Now. */
export function resolveTab(requested) {
  // Own properties only: `?tab=constructor` must not read Object.prototype.
  const id = Object.hasOwn(MOVED_TABS, requested ?? '') ? MOVED_TABS[requested] : requested;
  return TAB_IDS.has(id) ? id : DEFAULT_TAB;
}

export const tabHref = (tab) => `${AGENT_VAULT_PATH}?tab=${encodeURIComponent(tab)}`;
