/**
 * Bookings: the meetings people book with the owner in Microsoft Bookings,
 * shown on the Calendar (functions/src/lib/work-bookings). Here the owner
 * says which calendar they are on and what the meetings are called, asks the
 * server to look now, and switches it on. No booking is kept by the site.
 */
import React, { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import AdminField from '@/components/admin/shared/AdminField';
import useGuardedLoad from '@/components/admin/shared/useGuardedLoad';
import { getJSON, postJSON, sendJSON } from '@/lib/api';

const ROUTE = 'cms/work-bookings';
const EMPTY = Object.freeze({ bookings: null, missing: false });

async function load() {
  try {
    const { bookings } = await getJSON(ROUTE);
    return { bookings: bookings || null, missing: !bookings };
  } catch (error) {
    if (error?.status === 404) return { bookings: null, missing: true };
    throw error;
  }
}
const describeError = (error) => error?.message || 'The bookings settings could not be read.';

const linesOf = (text) =>
  text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

const count = (number, one, many) => `${number} ${number === 1 ? one : many}`;

/** Whether what is typed differs from what is saved, and whether what is saved can be used. */
function standOf({ mailbox, names }, typed) {
  const changed = typed.mailbox !== mailbox || typed.names.join('\n') !== names.join('\n');
  return { changed, ready: Boolean(mailbox) && names.length > 0 && !changed };
}

/** What a check found, in words. */
export function foundWords({ days, meetings, booked }) {
  const seen = `The site can read this calendar. In the next ${days} days it has `;
  if (meetings === 0) return `${seen}no meetings.`;
  if (booked === 0) {
    return `${seen}${count(meetings, 'meeting', 'meetings')}, and none has one of these names.`;
  }
  return `${seen}${count(booked, 'booking', 'bookings')}.`;
}

/** One request at a time, with its answer or its problem in words. */
function useSteps(first) {
  const [bookings, setBookings] = useState(first);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState('');
  const [problem, setProblem] = useState('');
  const run = async (work) => {
    setBusy(true);
    setSaid('');
    setProblem('');
    try {
      setSaid(await work());
    } catch (error) {
      setProblem(error?.message || 'That did not work. Try again in a moment.');
    } finally {
      setBusy(false);
    }
  };
  return {
    bookings,
    busy,
    said,
    problem,
    save: (settings, words, onSaved) =>
      run(async () => {
        const { bookings: saved } = await sendJSON(ROUTE, 'PUT', settings);
        setBookings(saved);
        onSaved?.(saved);
        return words;
      }),
    check: () => run(async () => foundWords(await postJSON(`${ROUTE}/check`, {}))),
  };
}

function BookingSettings({ first }) {
  const { bookings, busy, said, problem, save, check } = useSteps(first);
  const [mailbox, setMailbox] = useState(first.mailbox);
  const [names, setNames] = useState(first.names.join('\n'));
  const typed = { mailbox: mailbox.trim(), names: linesOf(names) };
  const { changed, ready } = standOf(bookings, typed);
  // The boxes then show what was saved: the server drops a name typed twice.
  const show = (saved) => {
    setMailbox(saved.mailbox);
    setNames(saved.names.join('\n'));
  };
  return (
    <>
      <div className="flex items-start justify-between gap-6">
        <div>
          <h2 id="bookings" className="type-section-title m-0 scroll-mt-24">
            Bookings
          </h2>
          <p className="m-0 mt-1 max-w-3xl text-muted-foreground">
            Meetings people book with you in Microsoft Bookings, on this Calendar with their name
            and time. The site reads them each time you open the Calendar and keeps none of them.
            Only you see them.
          </p>
        </div>
        <Switch
          checked={bookings.enabled}
          disabled={busy || (!bookings.enabled && !ready)}
          onCheckedChange={(enabled) =>
            save({ enabled }, enabled ? 'Your bookings show on the Calendar.' : 'Switched off.')
          }
          aria-labelledby="bookings"
        />
      </div>
      <form
        className="mt-6 space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          save(typed, 'Saved.', show);
        }}
      >
        <div className="grid items-start gap-4 lg:grid-cols-2 lg:gap-6">
          <AdminField
            id="bookings-mailbox"
            label="The calendar’s email address"
            hint="The account your booking page is on. The setup script must have let the site read it."
            className="space-y-2"
            plainLabel
            labelClassName="font-semibold"
          >
            <input
              id="bookings-mailbox"
              type="email"
              autoComplete="off"
              className="site-field"
              value={mailbox}
              onChange={(event) => setMailbox(event.target.value)}
            />
          </AdminField>
          <AdminField
            id="bookings-names"
            label="Your meeting types"
            hint="One on each line, exactly as Bookings shows them. Only meetings with one of these names are shown."
            className="space-y-2"
            plainLabel
            labelClassName="font-semibold"
          >
            <textarea
              id="bookings-names"
              rows={3}
              className="site-field"
              value={names}
              onChange={(event) => setNames(event.target.value)}
            />
          </AdminField>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" variant="outline" disabled={busy || !changed}>
            Save
          </Button>
          <Button type="button" variant="outline" onClick={check} disabled={busy || !ready}>
            Check now
          </Button>
        </div>
      </form>
      <p role="status" className="m-0 mt-4 font-medium empty:hidden">
        {said}
      </p>
      {problem && (
        <p role="alert" className="m-0 mt-4 text-bad">
          {problem}
        </p>
      )}
    </>
  );
}

/** The part when there are no settings to show: an older server, a failed read, or one on its way. */
function Waiting({ missing, error, onRetry }) {
  return (
    <>
      <h2 id="bookings" className="type-section-title m-0 scroll-mt-24">
        Bookings
      </h2>
      {error ? (
        <div className="mt-2 flex flex-wrap items-center gap-4">
          <p role="alert" className="m-0 text-bad">
            {error}
          </p>
          <Button variant="outline" onClick={onRetry}>
            Try again
          </Button>
        </div>
      ) : (
        <p className="m-0 mt-1 text-muted-foreground">
          {missing
            ? 'This starts after the next server deploy. Then the meetings people book with you can show on this Calendar.'
            : 'Reading your bookings settings…'}
        </p>
      )}
    </>
  );
}

export default function BookedMeetings() {
  const { data, error, refresh } = useGuardedLoad(load, { empty: EMPTY, describeError });
  return (
    <section aria-labelledby="bookings" className="rounded-xl border bg-card p-6">
      {data.bookings ? (
        <BookingSettings first={data.bookings} />
      ) : (
        <Waiting missing={data.missing} error={error} onRetry={refresh} />
      )}
    </section>
  );
}
