/**
 * The Integrations Hub's tabs, and where old addresses land (#570).
 *
 * Kept out of the page module so App.jsx can import the redirects without
 * pulling the lazily loaded page into the main bundle.
 */

export const INTEGRATIONS_PATH = '/admin/integrations';

export const TABS = Object.freeze([
  { id: 'overview', label: 'Overview' },
  // Second, not first: Overview stays what the page opens on, because a
  // broken service matters more on most days than one more to connect.
  { id: 'setup', label: 'Setup' },
  { id: 'services', label: 'Services' },
  { id: 'keys', label: 'Keys' },
  // Every credential's age and expiry, Key Vault and beyond (#1026). Beside
  // Keys because it is the other half of the same question: Keys writes a
  // Key Vault value, Credentials says which of every store's are due.
  { id: 'credentials', label: 'Credentials' },
  { id: 'identity', label: 'Identity' },
  // The directory is descriptive, so it sits after the operational tabs (#919).
  { id: 'directory', label: 'Directory' },
]);

export const DEFAULT_TAB = 'overview';

const TAB_IDS = new Set(TABS.map((tab) => tab.id));

/**
 * Tab ids that moved or were never ids here, so a bookmark or a hand-typed
 * link lands where its content went rather than on a blank page.
 *
 * `credentials` sent a guessed link to Keys until #1026 made it a tab of its
 * own; a link to it now lands on the register, which lists every Key Vault
 * secret too and says which are due.
 */
export const MOVED_TABS = Object.freeze({
  connections: 'overview',
  status: 'overview',
  'api-keys': 'keys',
  secrets: 'keys',
  connect: 'setup',
  entra: 'identity',
});

/** The tab to show for a `?tab=` value: its own, where it moved, or Overview. */
export function resolveTab(requested) {
  const id = MOVED_TABS[requested] ?? requested;
  return TAB_IDS.has(id) ? id : DEFAULT_TAB;
}

export function tabHref(tab) {
  return `${INTEGRATIONS_PATH}?tab=${encodeURIComponent(tab)}`;
}

/**
 * The two pages this hub replaced. Each redirects to the tab holding what it
 * used to show: Connections was the live status of every service, and API Keys
 * was the credential list.
 */
export const LEGACY_ROUTES = Object.freeze([
  { path: 'connections', to: tabHref('overview') },
  { path: 'api-keys', to: tabHref('keys') },
]);
