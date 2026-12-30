/**
 * Bookings: the meetings people book with the owner in Microsoft Bookings,
 * shown on the Calendar (functions/src/lib/work-bookings). They are on the
 * calendar of the business account (BusinessAccount.jsx). Here the owner says
 * what the meetings are called, asks the server to look now, and switches it
 * on or off. No booking is kept by the site.
 */
import React, { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import AdminField from '@/components/admin/shared/AdminField';
import Said from './Said';
import { useSaid } from './useBusiness';

const linesOf = (text) =>
  text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

const count = (number, one, many) => `${number} ${number === 1 ? one : many}`;

/** What a check found, in words. */
export function foundWords({ days, meetings, booked }) {
  const seen = `The site can read this calendar. In the next ${days} days it has `;
  if (meetings === 0) return `${seen}no meetings.`;
  if (booked === 0) {
    return `${seen}${count(meetings, 'meeting', 'meetings')}, and none has one of these names.`;
  }
  return `${seen}${count(booked, 'booking', 'bookings')}.`;
}

function NamesForm({ names, busy, ready, onSave, onCheck }) {
  const [typed, setTyped] = useState(names.join('\n'));
  const changed = linesOf(typed).join('\n') !== names.join('\n');
  return (
    <form
      className="mt-6 max-w-xl space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        // The box then shows what was saved: the server drops a name typed twice.
        onSave(linesOf(typed), (saved) => setTyped(saved.join('\n')));
      }}
    >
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
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
        />
      </AdminField>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="outline" disabled={busy || !changed}>
          Save
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={onCheck}
          disabled={busy || changed || !ready}
        >
          Check now
        </Button>
      </div>
    </form>
  );
}

export default function BookedMeetings({ business }) {
  const { busy, said, problem, run } = useSaid();
  const { bookings, save, step } = business;
  // The business account's card says what is missing or went wrong.
  if (!bookings) return null;
  const ready = bookings.status === 'connected' && bookings.names.length > 0;
  return (
    <section aria-labelledby="bookings" className="rounded-xl border bg-card p-6">
      <div className="flex items-start justify-between gap-6">
        <div>
          <h2 id="bookings" className="type-section-title m-0 scroll-mt-24">
            Bookings
          </h2>
          <p className="m-0 mt-1 max-w-3xl text-muted-foreground">
            Meetings people book with you, on this Calendar with their name and time. They come from
            your business account each time you open the Calendar, and the site keeps none of them.
            Only you see them.
          </p>
        </div>
        <Switch
          checked={bookings.enabled}
          disabled={busy || (!bookings.enabled && !ready)}
          onCheckedChange={(enabled) =>
            run(async () => {
              await save({ enabled });
              return enabled ? 'Your bookings show on the Calendar.' : 'Switched off.';
            })
          }
          aria-labelledby="bookings"
        />
      </div>
      <NamesForm
        names={bookings.names}
        busy={busy}
        ready={ready}
        onSave={(names, show) =>
          run(async () => {
            const answer = await save({ names });
            show(answer.bookings.names);
            return 'Saved.';
          })
        }
        onCheck={() => run(async () => foundWords(await step('check')))}
      />
      <Said said={said} problem={problem} />
    </section>
  );
}
