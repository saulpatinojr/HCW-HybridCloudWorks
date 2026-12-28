/**
 * The "Event" box under a stored talk's form (#2228), shown to the owner
 * only: the event (or events) on the private Events page that this talk
 * belongs to, the Session catalog sessions the talk gives there, and the
 * note to finish a talk that was made from an event. When no event holds
 * the talk yet, "Make its event" makes one from what the talk holds.
 *
 * Outside the talk's <form>, like the Pipeline box: nothing here saves the
 * talk, and its buttons never submit the form.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { routeMissing, sentence } from '@/lib/adminWrite';
import { sessionName, useLinkChoices } from '@/pages/admin/events/useLinkChoices';
import {
  STATUS_LABELS,
  eventHref,
  formatDays,
  sessionHref,
} from '@/pages/admin/events/eventsModel';
import {
  EVENT_CHANGED,
  EVENT_MADE_NOTE,
  SERVER_NOT_UPDATED,
  TALK_NEEDS_DETAILS_NOTE,
  loadTalkEvents,
  makeEventForTalk,
  markTalkDone,
  talkEntry,
} from './talkEvents';

function LinkedEvent({ event, talkId, onDone, busy, choices }) {
  const entry = talkEntry(event, talkId);
  return (
    <li className="space-y-2 rounded-lg border border-border p-3">
      <p>
        <Link to={eventHref(event.id)} className="font-medium underline">
          {event.name}
        </Link>
        <span className="text-muted-foreground">
          {' '}
          ·{' '}
          {[formatDays(event.startDate, event.endDate), STATUS_LABELS[event.status]]
            .filter(Boolean)
            .join(' · ')}
        </span>
      </p>
      {entry?.sessionIds?.length > 0 && (
        <div>
          <p className="text-sm font-medium text-muted-foreground">
            Sessions from your Session catalog given here
          </p>
          <ul className="text-sm">
            {entry.sessionIds.map((id) => (
              <li key={id}>
                <Link to={sessionHref(id)} className="underline">
                  {sessionName(choices, id)}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
      {entry?.needsDetails && (
        <div
          role="note"
          className="space-y-2 rounded-lg border border-warn-border bg-warn-soft px-3 py-2 text-warn"
        >
          <p>{TALK_NEEDS_DETAILS_NOTE}</p>
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={onDone}>
            Done
          </Button>
        </div>
      )}
    </li>
  );
}

/** The box's state and its two writes, one at a time. */
function useTalkEvents(talkId) {
  const [events, setEvents] = useState(null);
  const [message, setMessage] = useState('');
  const [made, setMade] = useState(false);
  const [missing, setMissing] = useState(false);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const latest = useRef(0);

  const read = useCallback(async () => {
    const ticket = ++latest.current;
    try {
      const list = await loadTalkEvents(talkId);
      if (ticket !== latest.current) return;
      setEvents(list);
      setMissing(false);
    } catch (error) {
      if (ticket !== latest.current) return;
      if (routeMissing(error)) setMissing(true);
      else setMessage(sentence(error, 'The event for this talk could not be read.'));
      setEvents([]);
    }
  }, [talkId]);

  useEffect(() => {
    (async () => {
      await read();
    })();
  }, [read]);

  const failed = async (error) => {
    if (routeMissing(error)) setMissing(true);
    else if (error?.status === 409 || error?.code === 'CONFLICT') {
      setMessage(EVENT_CHANGED);
      await read();
    } else setMessage(sentence(error, 'That did not work. Try again.'));
  };

  /** One write at a time: a second click while one is out does nothing. */
  const once = async (work) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setMessage('');
    try {
      await work();
    } catch (error) {
      await failed(error);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  const make = () =>
    once(async () => {
      const { event } = await makeEventForTalk(talkId);
      if (event) setEvents([event]);
      setMade(true);
    });

  const done = (event) =>
    once(async () => {
      const saved = await markTalkDone(event, talkId);
      if (saved) setEvents((list) => list.map((e) => (e.id === saved.id ? saved : e)));
    });

  return { events, message, made, missing, busy, make, done };
}

/** The events that hold this talk, or the button that makes its event. */
function TalkEventList({ state, talkId, choices }) {
  const { events, busy, make, done } = state;
  if (events === null) return <p className="text-muted-foreground">Loading…</p>;
  if (events.length === 0) {
    return (
      <div className="space-y-2">
        <p>No event holds this talk yet.</p>
        <Button type="button" size="sm" variant="outline" disabled={busy} onClick={make}>
          Make its event
        </Button>
      </div>
    );
  }
  return (
    <ul className="space-y-2">
      {events.map((event) => (
        <LinkedEvent
          choices={choices}
          key={event.id}
          event={event}
          talkId={talkId}
          busy={busy}
          onDone={() => done(event)}
        />
      ))}
    </ul>
  );
}

export default function TalkEventBox({ talkId }) {
  // Only the owner sees this box, and the owner can read the catalog's titles.
  const choices = useLinkChoices({ authReady: true });
  const state = useTalkEvents(talkId);
  const { message, made, missing } = state;

  return (
    <section
      aria-label="Event"
      className="space-y-2 rounded-xl border border-border p-4 md:p-6 text-sm"
    >
      <h3 className="type-card-title">Event</h3>
      <p className="text-sm text-muted-foreground">
        The event on your private Events page that this talk belongs to: its dates, trip, costs and
        who pays. Only you can see this box.
      </p>
      {missing ? (
        <p role="status">{SERVER_NOT_UPDATED}</p>
      ) : (
        <TalkEventList state={state} talkId={talkId} choices={choices} />
      )}
      {made && <p role="status">{EVENT_MADE_NOTE}</p>}
      {message && (
        <p role="alert" className="text-destructive">
          {message}
        </p>
      )}
    </section>
  );
}
