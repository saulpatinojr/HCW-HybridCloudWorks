/**
 * The Events page's data (#2228): the list and every write. An event's own
 * save and its delete carry the version stamp (etag) of the event on screen;
 * the API answers 409 (code CONFLICT) when another tab saved first, and the
 * page keeps the owner's typing and offers a reload. A trip item's save does
 * not need the latest stamp: the server re-reads and applies just that item.
 * Every write answers the whole event, which replaces the one on screen.
 *
 * The page can meet a server that has no events routes yet (the server
 * deploys only when the owner runs it); the shared write helper in
 * `@/lib/adminWrite` turns that into "the server has not been updated yet".
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { getJSON, postJSON, sendJSON } from '@/lib/api';
import { routeMissing, runWrite, sentence } from '@/lib/adminWrite';
import { EVENTS_ROUTE, eventRoute, makeTalkRoute, tripItemRoute, tripRoute } from './eventsModel';

/** The Events API answers 409 when another tab saved first. */
const writeOptions = (fallback) => ({
  fallback,
  conflictStatus: 409,
  conflictMessage: 'This event was changed somewhere else.',
});
const SAVE_EVENT = writeOptions('The event could not be saved.');
const SAVE_TRIP = writeOptions('The trip item could not be saved.');
const DELETE_TRIP = writeOptions('The trip item could not be deleted.');

/** Soonest first; an event with no start date last. */
const sortEvents = (list) =>
  [...list].sort(
    (a, b) =>
      (a.startDate || '9999').localeCompare(b.startDate || '9999') || a.name.localeCompare(b.name)
  );

/** One event in, the list with it replaced (or added), soonest first. */
function withEvent(list, event) {
  return sortEvents([...list.filter((entry) => entry.id !== event.id), event]);
}

/**
 * Every event, a page at a time: the server answers a page and a
 * `continuationToken` for the next, null on the last. The loop follows the
 * tokens to the end, however many pages there are, so no event is left out.
 * A server without paging answers everything with no token, which ends the
 * loop at once. A token the server has already given would loop forever, so
 * that one stops the read with an error on screen; it never shows a list
 * with events missing as if it were whole.
 */
export async function readAllEvents(read = getJSON) {
  const events = [];
  const seen = new Set();
  let token = null;
  do {
    const route = token
      ? `${EVENTS_ROUTE}?continuationToken=${encodeURIComponent(token)}`
      : EVENTS_ROUTE;
    const answer = await read(route);
    events.push(...(answer?.events || []));
    token = answer?.continuationToken || null;
    if (token && seen.has(token)) {
      throw new Error('The server sent the same page of events twice. Reload to try again.');
    }
    if (token) seen.add(token);
  } while (token);
  return sortEvents(events);
}

/** A list answer (or its failure) as the list's state. */
function applyList(events, failure, { setEvents, setServerMissing, setError }) {
  if (!failure) {
    setEvents(events);
    setServerMissing(false);
    setError(null);
  } else if (routeMissing(failure)) setServerMissing(true);
  else setError(sentence(failure, 'The events could not be loaded.'));
}

/** The list. The newest request wins: a slow answer must not replace a newer one. */
function useEventList(authReady, setError, setServerMissing) {
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const listToken = useRef(0);

  const reload = useCallback(async () => {
    const token = (listToken.current += 1);
    setLoading(true);
    let answer = null;
    let failure = null;
    try {
      answer = await readAllEvents();
    } catch (e) {
      failure = e;
    }
    if (token !== listToken.current) return;
    applyList(answer, failure, { setEvents, setServerMissing, setError });
    setLoading(false);
  }, [setError, setServerMissing]);

  useEffect(() => {
    // Started from an async function, as the Session Catalog's list is: the
    // list's own setState calls come after the request, not in the effect.
    if (authReady) {
      (async () => {
        await reload();
      })();
    }
  }, [authReady, reload]);

  return { events, setEvents, loading, reload };
}

export function useEvents({ authReady }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [conflict, setConflict] = useState(null);
  const [serverMissing, setServerMissing] = useState(false);
  const { events, setEvents, loading, reload } = useEventList(
    authReady,
    setError,
    setServerMissing
  );
  const setters = { setBusy, setError, setConflict, setServerMissing };
  const run = (call, options) => runWrite(call, options, setters);

  /** Keep the event a write answered, and hand it back. */
  const keep = (answer) => {
    if (answer?.event) setEvents((list) => withEvent(list, answer.event));
    return answer?.event ?? null;
  };

  const create = (fields) => run(() => postJSON(EVENTS_ROUTE, { fields }), SAVE_EVENT).then(keep);

  const update = (event, fields) =>
    run(() => sendJSON(eventRoute(event.id), 'PUT', { fields, etag: event.etag }), SAVE_EVENT).then(
      keep
    );

  const remove = async (event) => {
    const answer = await run(
      () => sendJSON(eventRoute(event.id), 'DELETE', { etag: event.etag }),
      writeOptions('The event could not be deleted.')
    );
    if (answer) setEvents((list) => list.filter((entry) => entry.id !== event.id));
    return Boolean(answer);
  };

  const addTrip = (event, fields) =>
    run(() => postJSON(tripRoute(event.id), { fields }), SAVE_TRIP).then(keep);

  const updateTrip = (event, itemId, fields) =>
    run(() => sendJSON(tripItemRoute(event.id, itemId), 'PUT', { fields }), SAVE_TRIP).then(keep);

  const removeTrip = (event, itemId) =>
    run(() => sendJSON(tripItemRoute(event.id, itemId), 'DELETE'), DELETE_TRIP).then(keep);

  /** Make (or find) the event's talk on Speaking; answers `{ talkId, created, event }` or null. */
  const makeTalk = async (event) => {
    // The event itself is saved: a talk that cannot be made says so, and
    // never turns the whole page into "the server has not been updated".
    const answer = await runWrite(
      () => postJSON(makeTalkRoute(event.id), {}),
      writeOptions('The talk could not be made on Speaking.'),
      { ...setters, setServerMissing: () => setError('The talk could not be made on Speaking.') }
    );
    keep(answer);
    return answer;
  };

  const clearMessages = () => {
    setError(null);
    setConflict(null);
  };

  return {
    events,
    loading,
    busy,
    error,
    conflict,
    serverMissing,
    reload,
    create,
    update,
    remove,
    addTrip,
    updateTrip,
    removeTrip,
    makeTalk,
    clearMessages,
  };
}
