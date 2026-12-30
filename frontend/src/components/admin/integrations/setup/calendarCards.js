/**
 * The two calendars as Setup cards. They are the same two connections as on
 * the Calendar's "Your other calendars" tab, read and changed by the same
 * code, so what is done on one page is what the other shows.
 */
import { CalendarCheck, CalendarDays } from 'lucide-react';
import useOutlook from '@/components/admin/calendar/outside/useOutlook';
import useBusiness, { useSaid } from '@/components/admin/calendar/outside/useBusiness';
import { useOutlookSteps } from '@/components/admin/calendar/outside/PersonalAccount';
import { foundWords } from '@/components/admin/calendar/outside/BookedMeetings';
import { hardAssign } from '@/lib/hardNavigate';
import { rememberReturn } from '@/lib/signInReturn';
import { SETUP_ADDRESS } from './setupModel';

export const CALENDARS_ADDRESS = '/admin/calendar?tab=outside';
const TIME = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short' });
const DAY = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium' });

/** The state of a read that has brought nothing: older server, failed, or on its way. */
export function readState({ missing, error }) {
  if (missing) return 'later';
  return error ? 'failed' : 'reading';
}

const connectedAs = (account) => (account ? `Connected as ${account}.` : 'Connected.');

const PERSONAL = Object.freeze({
  id: 'personal',
  name: 'Personal calendar',
  where: 'Microsoft',
  Icon: CalendarDays,
  about:
    'Outlook.com, Hotmail or Live. Your talks, exams and dates block time on it by themselves.',
  may: 'Add, move and remove its own dates, in a calendar named HCW.',
  cant: 'It leaves your other calendars alone.',
  kept: 'The sign-in, never your password.',
  leave:
    'HCW takes its dates off this calendar and forgets the sign-in. Everything stays here, and you can connect again.',
});

const PERSONAL_STATE = Object.freeze({ connected: 'on', 'signed-out': 'needs' });

function datesOnIt(last) {
  if (!last?.at) return 'Nothing has been sent yet.';
  const dates = last.count === 1 ? '1 date is' : `${last.count} dates are`;
  return `${dates} on it. Last checked ${TIME.format(new Date(last.at))}.`;
}

/** What the personal card offers: the code to type, the sign-in, or a look now. */
function personalActions(connection, steps, showCode) {
  if (connection.status === 'connected') return [{ label: 'Check now', onPress: steps.sync }];
  if (connection.waiting) return [{ label: 'Show the code', onPress: showCode, main: true }];
  // The app it signs in with has never been named: the Calendar has that step.
  if (!connection.clientId) return [{ label: 'Set it up', to: CALENDARS_ADDRESS, main: true }];
  const label = connection.status === 'signed-out' ? 'Connect again' : 'Connect';
  const connect = async () => {
    await steps.connect();
    showCode();
  };
  return [{ label, onPress: connect, main: true }];
}

/** `code` is what the sign-in dialog needs while Microsoft waits, else null. */
export function usePersonalCard(showCode) {
  const outlook = useOutlook();
  const steps = useOutlookSteps(outlook);
  const { connection } = outlook;
  if (!connection) {
    return {
      card: {
        ...PERSONAL,
        state: readState(outlook),
        problem: outlook.error,
        actions: [],
        retry: outlook.refresh,
      },
      code: null,
    };
  }
  const { status, waiting, account, last } = connection;
  const on = status === 'connected';
  const state = !on && waiting ? 'busy' : (PERSONAL_STATE[status] ?? 'off');
  return {
    card: {
      ...PERSONAL,
      state,
      title: on ? connectedAs(account) : '',
      detail: {
        on: datesOnIt(last),
        needs: 'Microsoft signed this account out, so new dates aren’t going to it.',
        busy: 'Microsoft is waiting for you to type a short code.',
      }[state],
      problem: steps.problem || (on && last?.error) || '',
      busy: steps.busy,
      actions: personalActions(connection, steps, showCode),
      onLeave: on ? steps.disconnect : null,
    },
    code: !on && waiting ? { waiting, step: outlook.step, onEnded: steps.setProblem } : null,
  };
}

const BUSINESS = Object.freeze({
  id: 'business',
  name: 'Business calendar',
  where: 'Microsoft',
  Icon: CalendarCheck,
  about: 'The meetings people book with you in Microsoft 365 show on your Admin calendar.',
  may: 'Read the time, the title and who’s invited.',
  cant: 'It can’t change anything, and never sees the text of a meeting.',
  kept: 'The sign-in, never your password. No booking is saved.',
  leave:
    'HCW forgets the sign-in, and your bookings no longer show. Nothing changes in Microsoft 365, and you can connect again.',
});

function businessActions(bookings, step, run) {
  if (bookings.status === 'connected') {
    // Nothing can be looked for until the owner has said what the meetings are called.
    if (!bookings.names?.length) return [{ label: 'Add meeting types', to: CALENDARS_ADDRESS }];
    return [
      { label: 'Check now', onPress: () => run(async () => foundWords(await step('check'))) },
    ];
  }
  if (!bookings.clientId || !bookings.mailbox) {
    return [{ label: 'Set it up', to: CALENDARS_ADDRESS, main: true }];
  }
  const leaveForMicrosoft = async () => {
    const { address } = await step('connect');
    rememberReturn(SETUP_ADDRESS);
    hardAssign(address);
  };
  const label = bookings.status === 'signed-out' ? 'Connect again' : 'Connect';
  return [{ label, onPress: () => run(leaveForMicrosoft), main: true }];
}

function businessDetail({ connectedAt, names }) {
  if (!names?.length) return 'Name your meeting types and your bookings show.';
  return connectedAt ? `Since ${DAY.format(new Date(connectedAt))}.` : 'Your bookings show.';
}

/** @param {string} firstProblem why Microsoft sent the owner back without a connection */
export function useBusinessCard(firstProblem) {
  const business = useBusiness();
  const { busy, said, problem, run } = useSaid(firstProblem);
  const { bookings, step } = business;
  if (!bookings) {
    return {
      ...BUSINESS,
      state: readState(business),
      problem: business.error,
      actions: [],
      retry: business.refresh,
    };
  }
  const state = PERSONAL_STATE[bookings.status] ?? 'off';
  const on = state === 'on';
  return {
    ...BUSINESS,
    state,
    title: on ? connectedAs(bookings.account) : '',
    detail: {
      on: businessDetail(bookings),
      needs: 'Microsoft signed this account out, so bookings don’t show.',
    }[state],
    said,
    problem,
    busy,
    actions: businessActions(bookings, step, run),
    onLeave: on
      ? () =>
          run(async () => {
            await step('disconnect');
            return 'Disconnected.';
          })
      : null,
  };
}
