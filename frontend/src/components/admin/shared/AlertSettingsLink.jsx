/**
 * The line a Page that shows alerts carries: where what is sent to Telegram,
 * and when, is decided. Every alert setting is found from that one Tab
 * (platform-settings/AlertSettingsTab.jsx). Both names are read from their
 * own lists, so this line cannot name the Tab by an old name.
 */
import React from 'react';
import AdminLink from '@/components/admin/shared/AdminLink';
import { ALERT_SETTINGS_HREF, ALERT_SETTINGS_TAB, TABS } from '../platform-settings/tabs';
import { navItemById } from '@/config/adminNav';

const PLACE = `${navItemById('platform-settings').label} → ${
  TABS.find((tab) => tab.id === ALERT_SETTINGS_TAB).label
}`;

export default function AlertSettingsLink() {
  return (
    <p className="text-sm text-muted-foreground">
      What is sent to Telegram, and when, is set on{' '}
      <AdminLink to={ALERT_SETTINGS_HREF} className="underline underline-offset-4">
        {PLACE}
      </AdminLink>
      .
    </p>
  );
}
