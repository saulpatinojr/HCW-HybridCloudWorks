/**
 * Integrations Hub (route `/admin/integrations`) — every third-party service,
 * whether it answers, and the keys it answers with.
 *
 * It replaced two pages about one subject from opposite ends: Connections
 * could tell you Publer was refusing calls, API Keys could rotate
 * `PUBLER-API-KEY`, and neither could do the other. Until #570 the merged page
 * was one long scroll. It now has a tab per duty, at the Newsletter hub's
 * standard (components/admin/integrations):
 *
 *   Overview  every service on one grid, broken and not-configured first, with
 *             Test all (one service at a time) and when each was last tested
 *   Setup     everything Admin needs connected, with a button each: the two
 *             calendars, the newsletter, the Telegram bot and the assistant's
 *             sign-ins, then one paste for each key and the timers' switches
 *   Services  one group at a time; each card has its test, its docs link,
 *             what it is for and where it is used, and the names and lights
 *             of the keys it uses
 *   Keys      every Key Vault credential, filtered by type, vendor, service
 *             and status: its light and last check, paste and generate, and
 *             "Activate now" while its switch is on (ADR 0059)
 *   Credentials  every credential in every store (Key Vault, GitHub, HCP
 *             Terraform, the lab host and the rest): its age, its expiry,
 *             whether anything renews it, overdue in red, and a recorded
 *             rotation date for the ones only the owner renews, which moves
 *             their Telegram reminder (#1026)
 *   Identity  the Entra configuration the browser and the API run on
 *
 * Deep links are `?tab=` (and `?group=` on Services); an unknown or moved tab
 * id lands where its content went, and `/admin/connections` and
 * `/admin/api-keys` redirect to Overview and Keys (tabs.js).
 *
 * Each tab loads its own data, with its own loading and error states, so one
 * refused request never blanks another tab or the tab bar. The session's test
 * results live here, on the page, so they survive switching tabs — and since
 * ADR 0033 each is recorded to `cms/integration-status`, so the last verdict
 * survives a reload too and the Health page can show it.
 *
 * No tab shows a credential value, masked or otherwise: no answer of the API
 * carries one.
 *
 * NO ACTIVITY TAB, ON PURPOSE. Key writes record only the latest
 * `lastWriteAt`/`lastWriteBy` per key (shown on each Keys row). An activation
 * does write audit rows, but there is no admin route that reads
 * `admin_audit_logs`. A history tab needs that backend first — see #570.
 */

import { LINK_PARAMS } from '@/lib/itemLinks';
import React from 'react';
import { useSearchParams } from 'react-router';
import PageHeader from '@/components/admin/shared/PageHeader';
import IntegrationsOverview from '@/components/admin/integrations/IntegrationsOverview';
import IntegrationsDirectory from '@/components/admin/integrations/IntegrationsDirectory';
import IntegrationsSetup from '@/components/admin/integrations/IntegrationsSetup';
import IntegrationsServices from '@/components/admin/integrations/IntegrationsServices';
import IntegrationsKeys from '@/components/admin/integrations/IntegrationsKeys';
import IntegrationsCredentials from '@/components/admin/integrations/IntegrationsCredentials';
import IntegrationsIdentity from '@/components/admin/integrations/IntegrationsIdentity';
import useServiceTests from '@/components/admin/integrations/useServiceTests';
import { TABS, resolveTab } from '@/components/admin/integrations/tabs';
import HubTabs from '@/components/admin/HubTabs';
import { navItemById } from '@/config/adminNav';

const HELP = [
  'Keys are kept in Azure Key Vault. You can save one here, and nobody can read it back.',
  'Overview lists every service, with the ones in trouble first. Press Test all to test every service that is safe to test, one after another.',
  'Setup is where you connect things. Press Connect and sign in, or paste a key. It also has the switches for what the site does by itself.',
  'Services has a card for each one: what it does for the site, where it is used, what data goes in or out, and what its key can reach. Press the beaker to test it.',
  'Keys is where you save them. Filter the list, open a key with its arrow, and paste a new one to replace the old one. To disconnect a service, replace its key or revoke it at the service.',
  'Credentials lists every key and password, with its age and when it runs out. Overdue is red. When you replace one the site can’t read, record the date here and its Telegram reminder moves too.',
  'Identity shows the Microsoft Entra settings that sign-in uses. Health tests your own sign-in against them.',
  'Every test result is saved, so you can still see when a service last worked or failed, here and on Health.',
];

export default function IntegrationsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = resolveTab(searchParams.get('tab'));
  const tests = useServiceTests();

  // The chosen Services group rides along in the URL on every tab, so it
  // survives a click on the active tab and a trip to another tab and back.
  const setTab = (id) => {
    if (id === activeTab) return;
    const group = searchParams.get('group');
    setSearchParams(group ? { tab: id, group } : { tab: id });
  };
  const openGroup = (group) => setSearchParams({ tab: 'services', group });
  // One service's card: the Services tab on its group, with the card marked.
  const openService = (service) =>
    setSearchParams({ tab: 'services', group: service.group, [LINK_PARAMS.service]: service.id });
  return (
    <div className="space-y-6">
      <PageHeader help={HELP} />

      <HubTabs
        tabs={TABS}
        active={activeTab}
        onSelect={setTab}
        idPrefix="integrations"
        label={navItemById('integrations').label}
      >
        {activeTab === 'overview' && (
          <IntegrationsOverview tests={tests} onOpenService={openService} />
        )}
        {activeTab === 'setup' && <IntegrationsSetup tests={tests} />}
        {activeTab === 'directory' && <IntegrationsDirectory tests={tests} />}
        {activeTab === 'services' && (
          <IntegrationsServices
            group={searchParams.get('group')}
            linkedService={searchParams.get(LINK_PARAMS.service)}
            onGroupChange={openGroup}
            onOpenKeys={() => setTab('keys')}
            tests={tests}
          />
        )}
        {activeTab === 'keys' && <IntegrationsKeys tests={tests} />}
        {activeTab === 'credentials' && <IntegrationsCredentials />}
        {activeTab === 'identity' && <IntegrationsIdentity />}
      </HubTabs>
    </div>
  );
}
