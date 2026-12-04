/**
 * The tab registry: which Pages have Tabs, read by the admin shell.
 *
 * The shell's second sidebar lists the open Page's Tabs. Each Page already
 * keeps its tab list in a small `tabs.js` (ids, labels, and `resolveTab`,
 * which turns a `?tab=` value into the tab it lands on). This file only
 * joins those lists to the nav registry's Page ids (config/adminNav.js), so
 * no tab is written twice.
 *
 * A Page's `tabs.js` imports nothing, because importing it here puts it in
 * the bundle every admin Page loads; a tab list kept inside the lazily
 * loaded page module would pull the whole page in with it. Every Page with
 * Tabs is listed: the last three (Platform Settings, Newsletter Hub, Search
 * Insights) moved their lists out of the page module in #1951, and
 * adminTabs.test.js fails if a page file with a tab bar is left out.
 */
import * as agents from '@/components/admin/agents/tabs';
import * as aiEngine from '@/components/admin/ai-engine/tabs';
import * as ambassador from '@/components/admin/ambassador/tabs';
import * as certifications from '@/components/admin/certifications/tabs';
import * as cloudflare from '@/components/admin/cloudflare/tabs';
import * as cost from '@/components/admin/cost/tabs';
import * as forgeStudio from '@/components/admin/forge-studio/tabs';
import * as integrations from '@/components/admin/integrations/tabs';
import * as labs from '@/components/admin/labs/tabs';
import * as linkie from '@/components/admin/linkie/tabs';
import * as listenAndLearn from '@/components/admin/listen-and-learn/tabs';
import * as newsletter from '@/components/admin/newsletter/tabs';
import * as platformSettings from '@/components/admin/platform-settings/tabs';
import * as recordingHub from '@/components/admin/recording-hub/tabs';
import * as searchConsole from '@/components/admin/search-console/tabs';
import * as social from '@/components/admin/social/tabs';
import * as speakingEvents from '@/components/admin/speaking-events/tabs';
import * as health from '@/pages/admin/health/tabs';

/** Nav id of a Page → its `tabs.js` module. */
const TAB_MODULES = Object.freeze({
  agents,
  'ai-engine': aiEngine,
  ambassador,
  certifications,
  cost,
  'forge-studio': forgeStudio,
  health,
  integrations,
  labs,
  // The Link Hub Page (named Linkie Hub until #1951) keeps its files under
  // the vendor's name too.
  'link-hub': linkie,
  'listen-and-learn': listenAndLearn,
  // The Networking Page (named Cloudflare until #1951) keeps its files under
  // the vendor's name.
  networking: cloudflare,
  'newsletter-hub': newsletter,
  'platform-settings': platformSettings,
  'recording-hub': recordingHub,
  // The Search Insights Page (named Search Console until #1951) keeps its
  // files under the product's name.
  'search-insights': searchConsole,
  'social-hub': social,
  speaking: speakingEvents,
});

/** The nav ids of every Page whose Tabs the shell lists. */
export const PAGES_WITH_TABS = Object.freeze(Object.keys(TAB_MODULES));

/** Whether the shell lists Tabs for the Page with this nav id. */
export function pageHasTabs(pageId) {
  return Object.hasOwn(TAB_MODULES, pageId ?? '');
}

/** The Page's tabs (`{ id, label }`), or an empty list for a Page without any. */
export function tabsForPage(pageId) {
  return pageHasTabs(pageId) ? TAB_MODULES[pageId].TABS : [];
}

/** The tab a `?tab=` value lands on for this Page, or null for a Page without tabs. */
export function activeTabForPage(pageId, requested) {
  return pageHasTabs(pageId) ? TAB_MODULES[pageId].resolveTab(requested) : null;
}
