/**
 * Calendar (route `/admin/calendar`) — the operational calendar for everything
 * ContentForge schedules (ADR 0033 §4, Amplify slice): content publishes,
 * newsletter sends, social posts, talks and CFP deadlines, certification
 * expirations and renewals, Ambassador deadlines, Listen & Learn releases.
 *
 * The grid itself is `SharedCalendar`, which the Newsletter Hub also embeds.
 * This page adds the Unscheduled panel (approved content waiting for a
 * date), the summary links, and the header's help.
 *
 * Until 2026-10-03 this page showed scheduled content only, in one month
 * view, with no reschedule or unschedule, and never refetched after a
 * change. Every write here refetches both the grid and the panel.
 *
 * The owner's own calendar alerts are one more kind on the grid (an "Alert"
 * chip on its due day) and have a panel of their own under it (add, edit,
 * done, snooze, delete, filter). A change on either side reaches the other:
 * the panel's changes make the grid read again, and a change made from an
 * alert chip's preview makes the panel read again.
 */
import React, { useCallback, useState } from 'react';
import { useNavigate } from 'react-router';
import { Calendar } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import PageHeader from '@/components/admin/shared/PageHeader';
import SharedCalendar from '@/components/admin/calendar/SharedCalendar';
import UnscheduledPanel from '@/components/admin/calendar/UnscheduledPanel';
import CalendarAlertsPanel from '@/components/admin/calendar-alerts/CalendarAlertsPanel';
import useCalendarAlerts from '@/components/admin/calendar-alerts/useCalendarAlerts';
import useUnscheduledContent from '@/components/admin/calendar/useUnscheduledContent';
import { useAuthReady } from '@/hooks/useAuthReady';
import { useAdminRole } from '@/hooks/useAdminRole';
import { satisfiesRole } from '@/config/adminNav';

// Kept short enough to open without scrolling on a 360 by 740 phone (#1951).
// What an alert is, and when one pops up, is in the question mark on the
// Calendar alerts card.
const HELP = [
  'Every dated item is here, each told apart by its icon and its word: publishes, newsletter sends, social posts, talks and CFP deadlines, certification dates, Ambassador deadlines, audio releases and your own alerts.',
  'Drag an Unscheduled card onto a day to schedule it at 09:00, or press its Schedule… button. Drag a scheduled publish to another day, or use its Reschedule button, to move it.',
  'Open any item for its actions; newsletter issues are canceled or moved on the Newsletter Hub. Times are in your browser’s time zone, named on the toolbar.',
  'A dashed red border with a crossed circle is a failed publish; a warning triangle, two items in one 15-minute slot.',
];

/**
 * The Calendar page (see the header): the shared grid, the Unscheduled panel
 * and the summary links, with both lists read again after every write.
 */
export default function CalendarPage() {
  const navigate = useNavigate();
  const { authReady } = useAuthReady();
  const role = useAdminRole();
  // The alerts routes need the editor role. A role the page was not told is left to
  // the server to judge, as RoleGate does, and the portal always tells it.
  const canUseAlerts = role === null || satisfiesRole(role, 'editor');
  const unscheduled = useUnscheduledContent(authReady);
  const [scheduleRequest, setScheduleRequest] = useState(null);
  // The grid reads again when the alerts panel changes an alert.
  const [alertsVersion, setAlertsVersion] = useState(0);
  const bumpGrid = useCallback(() => setAlertsVersion((version) => version + 1), []);
  const alerts = useCalendarAlerts({ enabled: authReady && canUseAlerts, onChanged: bumpGrid });
  const { reload: reloadAlerts } = alerts;
  // A change made from an alert chip's preview reaches the panel too.
  const gridChanged = useCallback(() => {
    unscheduled.refresh();
    if (canUseAlerts) reloadAlerts();
  }, [unscheduled, reloadAlerts, canUseAlerts]);

  const summary = [
    {
      label: 'Unscheduled',
      value: unscheduled.data.length,
      to: '/admin/review-queue?status=approved',
      hint: 'Approved content with no publish time, on the Review Queue',
    },
    {
      label: 'Instant Ready',
      value: unscheduled.data.filter((row) => row.contentStatus === 'forge_ready').length,
      to: '/admin/review-queue?status=ready_to_publish',
      hint: 'Forge-ready content, one click from publishing',
    },
    {
      label: 'Social queue',
      value: null,
      to: '/admin/social-hub?tab=queue',
      hint: 'Open the scheduled social queue',
    },
    {
      label: 'Newsletter',
      value: null,
      to: '/admin/newsletter-hub?tab=published',
      hint: 'Open the newsletter’s sent and scheduled issues',
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader icon={Calendar} help={HELP} />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-4">
        <div className="min-w-0 lg:col-span-3">
          <SharedCalendar
            enabled={authReady}
            unscheduled={unscheduled.data}
            onChanged={gridChanged}
            refreshToken={alertsVersion}
            scheduleRequest={scheduleRequest}
            onScheduleHandled={() => setScheduleRequest(null)}
          />
        </div>
        <div className="space-y-4">
          <UnscheduledPanel
            items={unscheduled.data}
            loading={unscheduled.loading}
            error={unscheduled.error}
            onRetry={unscheduled.refresh}
            onSchedule={(content) => setScheduleRequest({ content, day: new Date() })}
          />
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">Go to</CardTitle>
            </CardHeader>
            <CardContent className="space-y-1 text-xs">
              {summary.map(({ label, value, to, hint }) => (
                <button
                  key={label}
                  type="button"
                  onClick={() => navigate(to)}
                  title={hint}
                  aria-label={`${label}${value === null ? '' : `: ${value}`}. ${hint}`}
                  className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="text-muted-foreground">{label}</span>
                  {value !== null && <span className="font-medium tabular-nums">{value}</span>}
                </button>
              ))}
            </CardContent>
          </Card>
        </div>
      </div>

      {canUseAlerts && <CalendarAlertsPanel state={alerts} />}
    </div>
  );
}
