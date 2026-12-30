/**
 * The Cert tracker Page's tabs (#2436, design section 2). Kept out of the
 * page module so a link builder elsewhere can import the ids without the
 * lazily loaded page.
 */
import { navItemById } from '@/config/adminNav';

/** The page's route, from the nav registry. */
export const CERT_TRACKER_PATH = navItemById('cert-tracker').to;

export const TABS = Object.freeze([
  { id: 'queue', label: 'Queue' },
  { id: 'portal-checks', label: 'Portal checks' },
  { id: 'vouchers', label: 'Vouchers' },
  { id: 'passed', label: 'Passed' },
  { id: 'closed', label: 'Closed' },
]);

export const DEFAULT_TAB = 'queue';

const TAB_IDS = new Set(TABS.map((tab) => tab.id));

/** Words someone may type or link for a tab that has another id. */
export const MOVED_TABS = Object.freeze({
  portal: 'portal-checks',
  checks: 'portal-checks',
  voucher: 'vouchers',
  done: 'passed',
  expired: 'closed',
});

/** The tab to show for a `?tab=` value: its own, where it moved, or Queue. */
export function resolveTab(requested) {
  // Own properties only: `?tab=constructor` must not read Object.prototype.
  const id = Object.hasOwn(MOVED_TABS, requested ?? '') ? MOVED_TABS[requested] : requested;
  return TAB_IDS.has(id) ? id : DEFAULT_TAB;
}

export const tabHref = (tab) => `${CERT_TRACKER_PATH}?tab=${encodeURIComponent(tab)}`;
