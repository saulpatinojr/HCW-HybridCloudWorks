/**
 * Platform settings Hub (route `/admin/platform-settings`) — the `admin_config`
 * documents the pipeline reads on every run, one tab per concern (#571), at
 * the Newsletter hub's level of separation (components/admin/platform-settings):
 *
 *   All settings       the index: every setting document, where it is stored,
 *                      where it is edited, and a deep link (ADR 0033 Platform)
 *   Content defaults   default covers; a link to the newsletter's own settings
 *   Content types      what an item becomes and how it became an idea (ADR 0033)
 *   Social automation  autoposting to Publer on a live publish
 *   Audio              podcast feeds and the Listen & Learn voice
 *   Alerts and reminders  every alert setting: the cost alerts, the reminders
 *                      sheet with its Telegram test, and links to the rest
 *   Scheduled tasks    every job in the estate that runs on a clock, where it
 *                      runs and what it leaves behind (read-only)
 *   Change history     every save, who made it and what it recorded — including
 *                      the Sessionize speaker id saved on Integrations
 *
 * Each tab mounts only while it is open and loads its own settings, with its
 * own loading and error states, so a failure in one never blanks another.
 * Tabs deep-link with `?tab=`; an id this page does not know lands on the
 * index rather than on a blank page. The tab list and that rule are in
 * platform-settings/tabs.js.
 *
 * Settings stay where the thing they configure is seen working — the Audio
 * tab, the Newsletter hub, AI engine, Integrations — and the index is the map.
 * There is no single provider here, so the header names none: Publer is named
 * where it is used, on Social automation.
 */

import React from 'react';
import { useSearchParams } from 'react-router';
import PageHeader from '@/components/admin/shared/PageHeader';
import AllSettingsTab from '@/components/admin/platform-settings/AllSettingsTab';
import PlatformTab from '@/components/admin/platform-settings/PlatformTab';
import ContentDefaultsTab from '@/components/admin/platform-settings/ContentDefaultsTab';
import SocialAutomationTab from '@/components/admin/platform-settings/SocialAutomationTab';
import AudioTab from '@/components/admin/platform-settings/AudioTab';
import ChangeHistoryTab from '@/components/admin/platform-settings/ChangeHistoryTab';
import AlertSettingsTab from '@/components/admin/platform-settings/AlertSettingsTab';
import TaxonomyTab from '@/components/admin/platform-settings/TaxonomyTab';
import ScheduledTasksTab from '@/components/admin/platform-settings/ScheduledTasksTab';
import HubTabs from '@/components/admin/HubTabs';
import { TABS, resolveTab } from '@/components/admin/platform-settings/tabs';
import { navItemById } from '@/config/adminNav';

/**
 * Each tab's panel, by id. With TABS in platform-settings/tabs.js this is
 * the whole of adding a tab.
 */
const PANELS = Object.freeze({
  index: AllSettingsTab,
  platform: PlatformTab,
  content: ContentDefaultsTab,
  taxonomy: TaxonomyTab,
  social: SocialAutomationTab,
  audio: AudioTab,
  reminders: AlertSettingsTab,
  schedules: ScheduledTasksTab,
  history: ChangeHistoryTab,
});

const HELP = [
  'All settings is the map: every configuration document the platform reads, where it is stored, where it is edited, and a link. Nothing is edited on that tab.',
  'Content defaults, Content types & origins, Social automation and Audio each edit one group of documents. A save is checked against the exact shape the code reads, replaces the document whole, and is listed under Change history.',
  'Alerts and reminders is where to look for any alert: what is sent to Telegram and when, a test message, your dated reminders, and links to the few alert settings kept on other pages.',
  'Settings for the newsletter, AI engine, Sessionize, gallery folders, Plaud and Labs are changed on their own pages and listed here.',
  'Scheduled tasks lists every job in the estate that runs on a clock (GitHub Actions, the Function App, the lab host and the daily Claude session), with its schedule in plain words and a link to where it lives. Nothing is edited there.',
  'Change history lists every save with who made it and what it recorded (counts and choices, never contents), including the Sessionize speaker id saved on Integrations.',
];

export default function PlatformSettingsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const active = resolveTab(searchParams.get('tab'));
  const ActiveTab = PANELS[active];
  return (
    <div className="space-y-6">
      <PageHeader help={HELP} />

      <HubTabs
        tabs={TABS}
        active={active}
        onSelect={(id) => setSearchParams({ tab: id })}
        idPrefix="platform"
        label={navItemById('platform-settings').label}
      >
        <ActiveTab key={active} />
      </HubTabs>
    </div>
  );
}
