/**
 * "Given at" under an open Session catalog entry (#2228): the events on the
 * owner's private Events page whose talks give this session, each a link to
 * the event, with the talks on Speaking that give it there. One session can
 * be given at many events. Read only: the link is made on the event.
 */
import React, { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { routeMissing, sentence } from '@/lib/adminWrite';
import {
  STATUS_LABELS,
  eventHref,
  eventsGivingSession,
  formatDays,
  talkHref,
} from '@/pages/admin/events/eventsModel';
import { readAllEvents } from '@/pages/admin/events/useEvents';

export const GIVEN_AT_EMPTY =
  'Not linked to any event yet. Link it from an event on the Events page.';
export const GIVEN_AT_SERVER_MISSING =
  'The server has not been updated for Events yet, so where this session is given cannot be shown.';

export default function GivenAtBox({ sessionId }) {
  const [state, setState] = useState({ rows: null, message: '' });

  useEffect(() => {
    let live = true;
    (async () => {
      let next;
      try {
        next = { rows: eventsGivingSession(await readAllEvents(), sessionId), message: '' };
      } catch (error) {
        next = {
          rows: [],
          message: routeMissing(error)
            ? GIVEN_AT_SERVER_MISSING
            : sentence(error, 'The events could not be read.'),
        };
      }
      if (live) setState(next);
    })();
    return () => {
      live = false;
    };
  }, [sessionId]);

  const { rows, message } = state;
  return (
    <section
      aria-label="Given at"
      className="space-y-2 rounded-xl border border-border p-4 md:p-6 text-sm"
    >
      <h3 className="type-card-title">Given at</h3>
      {rows === null && <p className="text-muted-foreground">Loading…</p>}
      {message && <p role="status">{message}</p>}
      {rows?.length === 0 && !message && <p className="text-muted-foreground">{GIVEN_AT_EMPTY}</p>}
      {rows?.length > 0 && (
        <ul className="space-y-2">
          {rows.map(({ event, talks }) => (
            <li key={event.id}>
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
              <ul className="ml-4 list-disc">
                {talks.map((talk) => (
                  <li key={talk.id}>
                    <Link to={talkHref(talk.id)} className="underline">
                      The talk on Speaking
                    </Link>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
