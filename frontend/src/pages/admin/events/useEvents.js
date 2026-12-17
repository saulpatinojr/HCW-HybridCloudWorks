/**
 * The Events page's data (#2228): the list and every write. An event's own
 * save and its delete carry the version stamp (etag) of the event on screen;
 * the API answers 409 (code CONFLICT) when another tab saved first, and the
 * page keeps the owner's typing and offers a reload. A trip item's save does
 * not need the latest stamp: the server re-reads and applies just that item.
 * Every write answers the whole event, which replaces the one on screen.
 *
 * The website goes live when it merges and the server only when the owner
 * runs its deploy, so this page can meet a server that has no events routes
 * yet. That server answers with a plain 404 and no code of the API's own
 * (the API's own 404 always carries NOT_FOUND), and the page then says the
 * server has not been updated yet instead of showing an error.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { getJSON, postJSON, sendJSON } from '@/lib/api';
import { EVENTS_ROUTE, eventRoute, tripItemRoute, tripRoute } from './eventsModel';

/** A 404 from a server that has no events routes yet: no refusal code of the API's own. */
export const routeMissing = (error) => error?.status === 404 && !error?.code;
const isConflict = (error) => error?.status === 409 || error?.code === 'CONFLICT';
const sentence = (error, fallback) => error?.message || fallback;

/** One event in, the list with it replaced (or added), soonest first. */
function withEvent(list, event) {
  const rest = list.filter((entry) => entry.id !== event.id);
  return [...rest, event].sort(
    (a, b) =>
      (a.startDate || '9999').localeCompare(b.startDate || '9999') || a.name.localeCompare(b.name)
  );
}

export function useEvents({ authReady }) {
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [conflict, setConflict] = useState(null);
  const [serverMissing, setServerMissing] = useState(false);
  const listToken = useRef(0);

  const reload = useCallback(async () => {
    const token = (listToken.current += 1);
    setLoading(true);
    try {
      const answer = await getJSON(EVENTS_ROUTE);
      if (token !== listToken.current) return;
      setEvents(answer.events || []);
      setServerMissing(false);
      setError(null);
    } catch (e) {
      if (token !== listToken.current) return;
      if (routeMissing(e)) setServerMissing(true);
      else setError(sentence(e, 'The events could not be loaded.'));
    } finally {
      if (token === listToken.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    // Started from an async function, as the Session Catalog's list is: the
    // list's own setState calls come after the request, not in the effect.
    if (authReady) {
      (async () => {
        await reload();
      })();
    }
  }, [authReady, reload]);

  /** Run one write: busy meanwhile, old messages cleared. Answers the API's answer, or null when refused. */
  const run = useCallback(async (call, fallback) => {
    setBusy(true);
    setError(null);
    setConflict(null);
    try {
      return await call();
    } catch (e) {
      if (routeMissing(e)) setServerMissing(true);
      else if (isConflict(e)) setConflict(sentence(e, 'This event was changed somewhere else.'));
      else setError(sentence(e, fallback));
      return null;
    } finally {
      setBusy(false);
    }
  }, []);

  /** Keep the event a write answered, and hand it back. */
  const keep = (answer) => {
    if (answer?.event) setEvents((list) => withEvent(list, answer.event));
    return answer?.event ?? null;
  };

  const create = (fields) =>
    run(() => postJSON(EVENTS_ROUTE, { fields }), 'The event could not be saved.').then(keep);

  const update = (event, fields) =>
    run(
      () => sendJSON(eventRoute(event.id), 'PUT', { fields, etag: event.etag }),
      'The event could not be saved.'
    ).then(keep);

  const remove = async (event) => {
    const answer = await run(
      () => sendJSON(eventRoute(event.id), 'DELETE', { etag: event.etag }),
      'The event could not be deleted.'
    );
    if (answer) setEvents((list) => list.filter((entry) => entry.id !== event.id));
    return Boolean(answer);
  };

  const addTrip = (event, fields) =>
    run(() => postJSON(tripRoute(event.id), { fields }), 'The trip item could not be saved.').then(
      keep
    );

  const updateTrip = (event, itemId, fields) =>
    run(
      () => sendJSON(tripItemRoute(event.id, itemId), 'PUT', { fields }),
      'The trip item could not be saved.'
    ).then(keep);

  const removeTrip = (event, itemId) =>
    run(
      () => sendJSON(tripItemRoute(event.id, itemId), 'DELETE'),
      'The trip item could not be deleted.'
    ).then(keep);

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
