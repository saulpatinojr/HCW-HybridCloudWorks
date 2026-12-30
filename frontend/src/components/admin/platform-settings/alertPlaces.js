/**
 * Alert settings kept on another Page, for Platform settings → Alerts and
 * reminders (AlertSettingsTab.jsx), which is the one place every alert
 * setting is found from. The two forms that decide what is sent to Telegram,
 * and when, are drawn on that Tab itself; these are the rest.
 *
 * They stay where they are because each is part of a record or a list that
 * belongs to its own Page: a program's lead days are saved with the program,
 * and a calendar alert with the calendar. The Tab links to them and never
 * draws a second copy.
 *
 *   says   what it decides, in one or two sentences
 *   href   the Page and Tab that edit it; the place's name is read from the
 *          address (alertPlaces.test.js fails when it opens no Tab)
 */
import { PAGE_TABS } from '@/config/adminSearchIndex';

export const ALERT_PLACES = Object.freeze([
  {
    id: 'telegram-keys',
    says: 'Which Telegram bot sends your alerts, and to which chat. Only a super admin can change it.',
    href: '/admin/integrations?tab=keys',
  },
  {
    id: 'credential-dates',
    says: 'The date you made each credential. Its reminder is worked out from that date. Only a super admin can change it.',
    href: '/admin/integrations?tab=credentials',
  },
  {
    id: 'program-lead-days',
    says: 'How many days before a deadline or a renewal each program’s reminder is sent. Only a super admin can change it.',
    href: '/admin/ambassador?tab=settings',
  },
  {
    id: 'calendar-alerts',
    says: 'Your own notes with a day on them. They pop up when you sign in and are not sent to Telegram.',
    href: '/admin/calendar?tab=alerts',
  },
  {
    id: 'sent-alerts',
    says: 'The last 50 alerts sent to Telegram, and a button to send one again.',
    href: '/admin/health?tab=alerts',
  },
]);

/** "Integrations → Keys" for an address: the Page's and the Tab's names today, or '' when it opens no Tab. */
export function placeName(href) {
  for (const { page, tabs } of PAGE_TABS) {
    const tab = tabs.find((candidate) => candidate.to === href);
    if (tab) return `${page.label} → ${tab.label}`;
  }
  return '';
}
