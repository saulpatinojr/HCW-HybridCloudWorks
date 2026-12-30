/**
 * Calendar (route `/admin/calendar`): everything with a date, in one place
 * (ADR 0033 §4, Amplify slice; drawn to the owner's design of 2026-12-28).
 *
 *   Calendar            the shared grid (`SharedCalendar`, which the
 *                       Newsletter hub also embeds) with the opened item or
 *                       what is coming up beside it
 *   Waiting for a date  approved content with no publish time
 *   Alerts              the owner's own calendar alerts, the whole list
 *   Your other calendars  what goes to the owner's Outlook (the owner alone)
 *
 * Every write refetches what it can have changed: the grid, the waiting list
 * and the alerts. An alert is one more kind on the grid, on its due day, so
 * the alerts' changes make the grid read again and the other way round.
 */
import React, { useCallback, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router';
import HubTabs from '@/components/admin/HubTabs';
import PageHeader from '@/components/admin/shared/PageHeader';
import AddDate from '@/components/admin/calendar/AddDate';
import SharedCalendar from '@/components/admin/calendar/SharedCalendar';
import UnscheduledPanel from '@/components/admin/calendar/UnscheduledPanel';
import CalendarAlertsPanel from '@/components/admin/calendar-alerts/CalendarAlertsPanel';
import OtherCalendarsTab from '@/components/admin/calendar/outside/OtherCalendarsTab';
import useOutlook, { OutsideContext } from '@/components/admin/calendar/outside/useOutlook';
import useCalendarAlerts from '@/components/admin/calendar-alerts/useCalendarAlerts';
import useUnscheduledContent from '@/components/admin/calendar/useUnscheduledContent';
import { TABS, resolveTab } from '@/components/admin/calendar/tabs';
import { useAuthReady } from '@/hooks/useAuthReady';
import { useAdminRole } from '@/hooks/useAdminRole';
import { navItemById, satisfiesRole } from '@/config/adminNav';

// Kept short enough to open without scrolling on a 360 by 740 phone (#1951).
// What an alert is, and when one pops up, is in the question mark on the
// Calendar alerts card.
const HELP = [
  'Everything with a date is here: your talks and exams, what runs out or closes, the events you attend, what goes live on your site, and your own alerts.',
  'A solid block takes your time. A dashed one is held until you hear back. A flag is a day to remember, and a quiet grey one is something the site does by itself.',
  'Open anything to see it and change it. Drag a scheduled publish to another day, or use its Reschedule button. Times are in your browser’s time zone, named under the calendar.',
  'A dashed red border with a crossed circle is a failed publish. A warning triangle means two things at the same time.',
];

/** The other places a date is set or watched. */
const GO_TO = [
  ['/admin/review-queue?status=ready_to_publish', 'Ready to publish now'],
  ['/admin/social-hub?tab=queue', 'Social queue'],
  ['/admin/newsletter-hub?tab=published', 'Newsletter issues'],
];

function WaitingTab({ unscheduled, onSchedule }) {
  return (
    <div className="max-w-3xl space-y-4">
      <UnscheduledPanel
        items={unscheduled.data}
        loading={unscheduled.loading}
        error={unscheduled.error}
        onRetry={unscheduled.refresh}
        onSchedule={onSchedule}
      />
      <p className="m-0 flex flex-wrap gap-x-6 gap-y-2">
        {GO_TO.map(([to, label]) => (
          <Link key={to} to={to} className="underline underline-offset-4">
            {label}
          </Link>
        ))}
      </p>
    </div>
  );
}

export default function CalendarPage() {
  const { authReady } = useAuthReady();
  const { hash } = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const role = useAdminRole();
  // The alerts routes need the editor role. A role the page was not told is left to
  // the server to judge, as RoleGate does, and the portal always tells it.
  const canUseAlerts = role === null || satisfiesRole(role, 'editor');
  const unscheduled = useUnscheduledContent(authReady);
  const [scheduleRequest, setScheduleRequest] = useState(null);
  // The grid reads again when something outside it changed what it shows.
  const [version, setVersion] = useState(0);
  const bumpGrid = useCallback(() => setVersion((current) => current + 1), []);
  const alerts = useCalendarAlerts({ enabled: authReady && canUseAlerts, onChanged: bumpGrid });
  const { reload: reloadAlerts } = alerts;
  // A change made from an alert on the grid reaches the list too.
  const gridChanged = useCallback(() => {
    unscheduled.refresh();
    if (canUseAlerts) reloadAlerts();
  }, [unscheduled, reloadAlerts, canUseAlerts]);

  // What leaves the site is the owner's alone, on the server too.
  const owner = role === null || satisfiesRole(role, 'super_admin');
  const outlook = useOutlook(authReady && owner);

  // Each tab names the lowest role it is shown to (calendar/tabs.js), which the
  // search reads too. A role the page was not told is left to the server.
  const tabs = TABS.filter(
    ({ minRole }) => !minRole || role === null || satisfiesRole(role, minRole)
  );
  const requested = resolveTab(searchParams.get('tab'), hash);
  const active = tabs.some(({ id }) => id === requested) ? requested : 'calendar';
  // Leaves a `#alerts` behind, so the address says the tab that is open.
  const setTab = (tab) => setSearchParams({ tab });

  return (
    <OutsideContext.Provider value={outlook.connection}>
      <div className="space-y-6">
        <PageHeader help={HELP} actions={<AddDate enabled={authReady} onSaved={bumpGrid} />} />
        <HubTabs
          tabs={tabs}
          active={active}
          onSelect={setTab}
          idPrefix="calendar"
          label={navItemById('calendar').label}
        >
          {active === 'calendar' && (
            <SharedCalendar
              beside
              enabled={authReady}
              unscheduled={unscheduled.data}
              onChanged={gridChanged}
              refreshToken={version}
              scheduleRequest={scheduleRequest}
              onScheduleHandled={() => setScheduleRequest(null)}
            />
          )}
          {active === 'waiting' && (
            <WaitingTab
              unscheduled={unscheduled}
              onSchedule={(content) => {
                setScheduleRequest({ content, day: new Date() });
                setTab('calendar');
              }}
            />
          )}
          {active === 'alerts' && <CalendarAlertsPanel state={alerts} />}
          {active === 'outside' && <OtherCalendarsTab outlook={outlook} />}
        </HubTabs>
      </div>
    </OutsideContext.Provider>
  );
}
