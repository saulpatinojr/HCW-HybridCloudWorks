/**
 * One event on the Events page (#2228): where and when, its key dates, what
 * it costs (estimate beside actual, line by line, with who pays each), the
 * approval, and the trip underneath. The website and registration links are
 * the event's own data, opened in a new tab; the page never registers,
 * books or pays for anything.
 *
 * The "Speaking" box is the event's side of the circle: each talk it holds
 * links to Speaking, each session given there to the Session Catalog, and
 * both of those link back here. An event made from a talk, or a talk made
 * from this event, carries a note until the owner presses Done.
 *
 * A talk also carries a note when its day or its event web page is no longer
 * the event's (talkDrift.js), with a button for each direction: take the
 * talk's value here (an ordinary save of this event), or write this event's
 * value to the talk (Speaking's own save, `upsertSpeakerEvent`, sending that
 * one field and the version of the talk this page read, exactly as a row on
 * Speaking changes one setting).
 */
import React from 'react';
import { ExternalLink, Mic2, Pencil, Trash2 } from 'lucide-react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { postJSON } from '@/lib/api';
import TripItems from './TripItems';
import {
  APPROVAL_LABELS,
  COLOR_LABELS,
  COLOR_SWATCH,
  COST_LINES,
  COST_LINE_LABELS,
  PAYER_LABELS,
  STATUS_LABELS,
  costTotals,
  fieldsWith,
  formatDays,
  formatMoney,
  mapLink,
  overlapping,
  payerOfLine,
  sessionHref,
  talkHref,
  eventHref,
} from './eventsModel';
import { eventPatchFor, talkDrift, talkPatchFor } from './talkDrift';
import { sessionName, talkName, talkRecord } from './useLinkChoices';

function Detail({ label, children }) {
  if (!children) return null;
  return (
    <div className="text-sm">
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className="text-foreground">{children}</dd>
    </div>
  );
}

function OutsideLink({ href, children }) {
  if (!href) return null;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1 underline"
    >
      {children} (new tab) <ExternalLink className="h-3 w-3" aria-hidden="true" />
    </a>
  );
}

function CostTable({ event }) {
  const money = (amount) => formatMoney(amount, event.currency) || '—';
  const totals = costTotals(event);
  return (
    <table className="w-full text-sm">
      <caption className="mb-2 text-left text-base font-semibold">Costs</caption>
      <thead>
        <tr className="text-left text-xs text-muted-foreground">
          <th scope="col" className="py-1 pr-2 font-medium">
            Cost
          </th>
          <th scope="col" className="py-1 pr-2 font-medium">
            Estimate
          </th>
          <th scope="col" className="py-1 pr-2 font-medium">
            Actual
          </th>
          <th scope="col" className="py-1 font-medium">
            Who pays
          </th>
        </tr>
      </thead>
      <tbody>
        {COST_LINES.map((line) => (
          <tr key={line} className="border-t border-border">
            <th scope="row" className="py-1 pr-2 text-left font-medium">
              {COST_LINE_LABELS[line]}
            </th>
            <td className="py-1 pr-2">{money(event.costs[line].estimate)}</td>
            <td className="py-1 pr-2">{money(event.costs[line].actual)}</td>
            <td className="py-1">{PAYER_LABELS[payerOfLine(event, line)]}</td>
          </tr>
        ))}
        <tr className="border-t border-border font-semibold">
          <th scope="row" className="py-1 pr-2 text-left">
            Total
          </th>
          <td className="py-1 pr-2">{money(totals.estimate)}</td>
          <td className="py-1 pr-2">{money(totals.actual)}</td>
          <td />
        </tr>
      </tbody>
    </table>
  );
}

function PriceWindows({ event }) {
  if (event.priceWindows.length === 0) return null;
  return (
    <div className="space-y-1">
      <h3 className="text-sm font-semibold">Registration prices</h3>
      <ul className="space-y-0.5 text-sm">
        {event.priceWindows.map((entry, index) => (
          // Price windows have no id of their own; their order is the event's.

          <li key={index}>
            {entry.label}: {formatMoney(entry.amount, event.currency) || 'price not set'}
            {entry.endsOn ? `, until ${formatDays(entry.endsOn)}` : ''}
          </li>
        ))}
      </ul>
    </div>
  );
}

function KeyDates({ event }) {
  if (event.keyDates.length === 0) return null;
  return (
    <div className="space-y-1">
      <h3 className="text-sm font-semibold">Reminders</h3>
      <ul className="space-y-0.5 text-sm">
        {event.keyDates.map((entry, index) => (
          <li key={index}>
            {formatDays(entry.date)}: {entry.label}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Clashes({ event, events }) {
  const others = overlapping(event, events);
  if (others.length === 0) return null;
  return (
    <p
      role="note"
      className="rounded-lg border border-warn-border bg-warn-soft px-3 py-2 text-sm text-warn"
    >
      Overlaps with{' '}
      {others.map((other, index) => (
        <React.Fragment key={other.id}>
          {index > 0 && ', '}
          <Link to={eventHref(other.id)} className="underline">
            {other.name}
          </Link>
        </React.Fragment>
      ))}
      . See both, and any talks, on the{' '}
      <Link to="/admin/calendar" className="underline">
        Calendar
      </Link>
      .
    </p>
  );
}

function Note({ children, action }) {
  return (
    <div
      role="note"
      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warn-border bg-warn-soft px-3 py-2 text-sm text-warn"
    >
      <span>{children}</span>
      {action}
    </div>
  );
}

/** Save the event with one change laid over what is stored, under the version on screen. */
const saveWith = (data, event, patch) => data.update(event, fieldsWith(event, patch));

export const TALK_CHANGED =
  'This talk was changed or deleted on Speaking after this page read it, so nothing was saved. Try again if it is still needed.';

/** What each difference says, and what its two buttons are called. */
const DIFFERENCE_WORDS = {
  day: (difference) => ({
    says: `The talk on Speaking says ${formatDays(difference.talkValue)}. This event says ${formatDays(
      difference.eventValue,
      difference.eventEnd
    )}.`,
    value: '',
    more: `${
      difference.eventEnd
        ? "Using the talk's day here moves the whole event and keeps its length. "
        : ''
    }Reminders and trip items keep their own dates.`,
    here: `Use ${formatDays(difference.talkValue)} here`,
    there: `Use ${formatDays(difference.eventValue)} on Speaking`,
    saved: `The talk on Speaking now says ${formatDays(difference.eventValue)}.`,
  }),
  webPage: (difference) => ({
    says: 'The talk on Speaking has another event web page:',
    value: difference.talkValue,
    more: difference.fitsEvent
      ? ''
      : 'That address is not one an event can keep, so it can only be replaced on Speaking.',
    here: "Use the talk's web page here",
    there: "Use this event's web page on Speaking",
    saved: "The talk on Speaking now has this event's web page.",
  }),
};

const TALK_NOT_CHANGED = 'The talk could not be changed. Try again, or change it on Speaking.';

/**
 * Write one value of this event to a talk, through Speaking's own save and
 * under the version of the talk this page read. Then the talks are read
 * again either way, so the note shows the talk as it is stored now. One
 * write at a time; `message` says how the last one ended.
 */
function useTalkWrite(talkId, record, reload) {
  const [saving, setSaving] = React.useState(false);
  const [message, setMessage] = React.useState(null);
  // Stops a second press that lands before the first has drawn the buttons as busy.
  const sending = React.useRef(false);
  const write = async (difference, saved) => {
    if (sending.current) return;
    sending.current = true;
    setSaving(true);
    setMessage(null);
    let ended = { role: 'status', text: saved };
    try {
      await postJSON('upsertSpeakerEvent', {
        docId: talkId,
        data: talkPatchFor(difference),
        merge: true,
        ifMatch: record._etag,
      });
    } catch (err) {
      ended = { role: 'alert', text: err?.status === 412 ? TALK_CHANGED : TALK_NOT_CHANGED };
    }
    await reload?.();
    sending.current = false;
    setSaving(false);
    setMessage(ended);
  };
  return { saving, message, write, clear: () => setMessage(null) };
}

/**
 * Where this event and one of its talks no longer agree, each with its two
 * buttons. Nothing is drawn when they agree, or when the talk's record could
 * not be read. The talk is written only under the version this page read
 * (`_etag`); a record without one gets a link to Speaking in place of the
 * button, because a save that names no version could bring back a talk that
 * was deleted meanwhile.
 */
function TalkDifferences({ event, talk, choices, data }) {
  const record = talkRecord(choices, talk.id);
  const talkWrite = useTalkWrite(talk.id, record, choices.reload);
  const differences = talkDrift(event, record);
  if (differences.length === 0 && !talkWrite.message) return null;

  const busy = talkWrite.saving || data.busy;
  const takeHere = (difference) => {
    talkWrite.clear();
    return saveWith(data, event, eventPatchFor(event, difference));
  };

  return (
    <>
      {differences.map((difference) => {
        const words = DIFFERENCE_WORDS[difference.fact](difference);
        return (
          <Note
            key={difference.fact}
            action={
              <span className="flex flex-wrap items-center gap-2">
                {difference.fitsEvent && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => takeHere(difference)}
                    disabled={busy}
                  >
                    {words.here}
                  </Button>
                )}
                {record._etag ? (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => talkWrite.write(difference, words.saved)}
                    disabled={busy}
                  >
                    {words.there}
                  </Button>
                ) : (
                  <Link to={talkHref(talk.id)} className="underline">
                    Change it on Speaking
                  </Link>
                )}
              </span>
            }
          >
            {words.says}
            {words.value && <span className="block break-all">{words.value}</span>}
            <span className="block">
              {words.more} If the talk is shown on the public site, a change to it appears there at
              the next Publish on Speaking.
            </span>
          </Note>
        );
      })}
      {talkWrite.message && (
        <p
          role={talkWrite.message.role}
          className={`text-sm ${talkWrite.message.role === 'alert' ? 'text-destructive' : 'text-muted-foreground'}`}
        >
          {talkWrite.message.text}
        </p>
      )}
    </>
  );
}

function TalkEntry({ event, talk, choices, data }) {
  const done = () =>
    saveWith(data, event, {
      talks: (event.talks || []).map((t) => ({
        ...t,
        needsDetails: t.id === talk.id ? false : t.needsDetails,
      })),
    });
  return (
    <li className="space-y-1 rounded-lg border border-border p-3">
      <Link to={talkHref(talk.id)} className="inline-flex items-center gap-1 font-medium underline">
        <Mic2 className="h-4 w-4" aria-hidden="true" /> {talkName(choices, talk.id)}
      </Link>
      {(talk.sessionIds || []).length > 0 ? (
        <ul className="flex flex-wrap gap-x-3 text-sm" aria-label="Sessions given">
          {talk.sessionIds.map((id) => (
            <li key={id}>
              <Link to={sessionHref(id)} className="underline">
                {sessionName(choices, id)}
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-muted-foreground">
          No sessions from your library linked yet. Edit the event to add them.
        </p>
      )}
      {talk.needsDetails && (
        <Note
          action={
            <Button size="sm" variant="outline" onClick={done} disabled={data.busy}>
              Done
            </Button>
          }
        >
          This talk was made on Speaking from this event, with only its name, date and place. Open
          it to add its sessions and description, then press Done.
        </Note>
      )}
      <TalkDifferences event={event} talk={talk} choices={choices} data={data} />
    </li>
  );
}

/** The talks at this event, each with its sessions from the library, or a way to make one. */
function SpeakingBox({ event, choices, data }) {
  // A server from before talks were linked answers no list at all.
  const talks = event.talks || [];
  const [asked, setAsked] = React.useState(false);
  const make = async () => {
    if (asked) return;
    setAsked(true);
    try {
      await data.makeTalk(event);
    } finally {
      setAsked(false);
    }
  };
  return (
    <section className="space-y-2" aria-label="Speaking">
      <h3 className="text-sm font-semibold">Speaking</h3>
      {talks.length > 0 ? (
        <ul className="space-y-2">
          {talks.map((talk) => (
            <TalkEntry key={talk.id} event={event} talk={talk} choices={choices} data={data} />
          ))}
        </ul>
      ) : (
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <span>No talk at this event.</span>
          <Button size="sm" variant="outline" onClick={make} disabled={asked || data.busy}>
            Make its talk on Speaking
          </Button>
        </div>
      )}
    </section>
  );
}

export default function EventView({ event, events, data, choices, onEdit, onDelete }) {
  return (
    <article className="space-y-5" aria-label={event.name}>
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            {event.color && (
              <span
                className={`h-3 w-3 shrink-0 rounded-full ${COLOR_SWATCH[event.color]}`}
                aria-hidden="true"
              />
            )}
            {event.name}
          </h2>
          <p className="text-sm text-muted-foreground">
            {[formatDays(event.startDate, event.endDate), event.city, STATUS_LABELS[event.status]]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
        <div className="flex gap-2">
          <Button
            size="sm"
            variant="outline"
            className="gap-1"
            onClick={onEdit}
            disabled={data.busy}
          >
            <Pencil className="h-4 w-4" aria-hidden="true" /> Edit event
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="gap-1"
            onClick={onDelete}
            disabled={data.busy}
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" /> Delete event
          </Button>
        </div>
      </header>
      {event.needsDetails && (
        <Note
          action={
            <Button
              size="sm"
              variant="outline"
              onClick={() => saveWith(data, event, { needsDetails: false })}
              disabled={data.busy}
            >
              Done
            </Button>
          }
        >
          This event was made from a talk on Speaking with only its name, date and place. Edit it to
          add the venue, reminders, costs and who pays, then press Done.
        </Note>
      )}
      <Clashes event={event} events={events} />
      <dl className="grid gap-3 sm:grid-cols-2">
        <Detail label="Venue">{event.venue}</Detail>
        <Detail label="Venue address">{event.venueAddress}</Detail>
        <Detail label="Map position">
          {event.locationCoords && (
            <OutsideLink href={mapLink(event.locationCoords)}>
              {event.locationCoords} on a map
            </OutsideLink>
          )}
        </Detail>
        <Detail label="Sponsor">{event.sponsor}</Detail>
        <Detail label="Colour on the Calendar">{COLOR_LABELS[event.color]}</Detail>
        <Detail label="Event web page">
          <OutsideLink href={event.websiteUrl}>Event web page</OutsideLink>
        </Detail>
        <Detail label="Registration page">
          <OutsideLink href={event.registrationUrl}>Registration page</OutsideLink>
        </Detail>
        <Detail label="Who pays for this event">{PAYER_LABELS[event.payer]}</Detail>
        <Detail label="Approval to have it paid">{APPROVAL_LABELS[event.approval]}</Detail>
      </dl>
      {event.notes && <p className="whitespace-pre-wrap text-sm">{event.notes}</p>}
      <SpeakingBox event={event} choices={choices} data={data} />
      <KeyDates event={event} />
      <CostTable event={event} />
      <PriceWindows event={event} />
      {event.reimbursementNotes && (
        <div className="space-y-1">
          <h3 className="text-sm font-semibold">Reimbursement notes</h3>
          <p className="whitespace-pre-wrap text-sm">{event.reimbursementNotes}</p>
        </div>
      )}
      <TripItems key={event.id} event={event} data={data} />
    </article>
  );
}
