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
import { EVENTS_ROUTE, eventRoute, tripItemRoute, tripRoute } from './eventsModel';

/** The Events API answers 409 when another tab saved first. */
const writeOptions = (fallback) => ({
  fallback,
  conflictStatus: 409,
  conflictMessage: 'This event was changed somewhere else.',
});
const SAVE_EVENT = writeOptions('The event could not be saved.');
const SAVE_TRIP = writeOptions('The trip item could not be saved.');
const DELETE_TRIP = writeOptions('The trip item could not be deleted.');

/** One event in, the list with it replaced (or added), soonest first. */
function withEvent(list, event) {
  const rest = list.filter((entry) => entry.id !== event.id);
  return [...rest, event].sort(
    (a, b) =>
      (a.startDate || '9999').localeCompare(b.startDate || '9999') || a.name.localeCompare(b.name)
  );
}

/** A list answer (or its failure) as the list's state. */
function applyList(answer, failure, { setEvents, setServerMissing, setError }) {
  if (!failure) {
    setEvents(answer.events || []);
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
      answer = await getJSON(EVENTS_ROUTE);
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
    clearMessages,
  };
}
