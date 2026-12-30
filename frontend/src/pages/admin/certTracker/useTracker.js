/**
 * The Cert tracker Page's data (#2436, T3): the list, the open record and
 * the writes. A save and a delete carry the etag of the record on screen;
 * the API answers 409 (code CONFLICT) when another tab saved first, and the
 * Page keeps the owner's form and offers a reload. Nothing here retries a
 * write: the spark and **Checked today** routes retry a lost race on the
 * server, under the record's etag.
 *
 * The website goes live when it merges and the server only when the owner
 * runs its deploy, so this Page can meet a server with no tracker routes
 * yet. That server answers a plain 404 with no code of the API's own
 * (`routeMissing`), and the Page then says the server has not been updated
 * yet. Before the Terraform apply that creates `cert_tracker`, the API
 * answers 503 NOT_PROVISIONED, and the Page says that instead.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { getJSON, postJSON, sendJSON } from '@/lib/api';
import { routeMissing, runWrite, sentence } from '@/lib/adminWrite';
import {
  TRACKER_ROUTE,
  portalCheckedRoute,
  recordRoute,
  sparkRoute,
  sparksRoute,
} from './trackerModel';

/** The most pages of 200 the list reads; the owner's records are a few dozen at most. */
export const MAX_LIST_PAGES = 10;

const isNotProvisioned = (error) => error?.code === 'NOT_PROVISIONED';

const writeOptions = (fallback) => ({
  fallback,
  conflictStatus: 409,
  conflictMessage: 'This record was changed somewhere else.',
});

/** Every page of the list, followed by its continuation token. */
export async function readAllRecords(read = getJSON) {
  const items = [];
  let token = null;
  let today = null;
  for (let page = 0; page < MAX_LIST_PAGES; page += 1) {
    const query = new URLSearchParams({ limit: '200' });
    if (token) query.set('continuationToken', token);
    const answer = await read(`${TRACKER_ROUTE}?${query.toString()}`);
    items.push(...(Array.isArray(answer?.items) ? answer.items : []));
    today = answer?.today ?? today;
    token = answer?.continuationToken || null;
    if (!token) return { items, today, complete: true };
  }
  return { items, today, complete: false };
}

function useTrackerList(authReady, setError, setServerMissing) {
  const [items, setItems] = useState([]);
  const [today, setToday] = useState(null);
  const [complete, setComplete] = useState(true);
  const [loading, setLoading] = useState(true);
  const [notProvisioned, setNotProvisioned] = useState(false);
  const listToken = useRef(0);

  const loadList = useCallback(async () => {
    const token = (listToken.current += 1);
    let answer = null;
    let failure = null;
    try {
      answer = await readAllRecords();
    } catch (e) {
      failure = e;
    }
    // The newest request wins: a slow answer must not replace a newer one.
    if (token !== listToken.current) return;
    if (failure) {
      setServerMissing(routeMissing(failure));
      setNotProvisioned(!routeMissing(failure) && isNotProvisioned(failure));
      if (!routeMissing(failure) && !isNotProvisioned(failure)) {
        setError(sentence(failure, 'The tracker could not be loaded.'));
      }
    } else {
      setItems(answer.items);
      setToday(answer.today);
      setComplete(answer.complete);
      setNotProvisioned(false);
      setServerMissing(false);
      setError(null);
    }
    setLoading(false);
  }, [setError, setServerMissing]);

  useEffect(() => {
    if (authReady) {
      (async () => {
        await loadList();
      })();
    }
  }, [authReady, loadList]);

  const reload = useCallback(() => {
    setLoading(true);
    return loadList();
  }, [loadList]);

  return { items, today, complete, loading, notProvisioned, reload };
}

function useTrackerRecord(setError, setServerMissing) {
  const [current, setCurrent] = useState(null);
  const [opening, setOpening] = useState(false);
  const latestOpen = useRef(0);

  const open = useCallback(
    async (id) => {
      const ticket = ++latestOpen.current;
      setCurrent(null);
      setOpening(true);
      setError(null);
      try {
        const answer = await getJSON(recordRoute(id));
        if (ticket === latestOpen.current) setCurrent(answer.item);
      } catch (e) {
        if (ticket !== latestOpen.current) return;
        if (routeMissing(e)) setServerMissing(true);
        else if (e?.code === 'NOT_FOUND') setError('That record is not in the tracker any more.');
        else setError(sentence(e, 'The record could not be opened.'));
      } finally {
        if (ticket === latestOpen.current) setOpening(false);
      }
    },
    [setError, setServerMissing]
  );

  const close = useCallback(() => {
    latestOpen.current += 1;
    setCurrent(null);
    setOpening(false);
  }, []);

  return { current, setCurrent, opening, open, close };
}

export function useTracker({ authReady }) {
  const [error, setError] = useState(null);
  const [conflict, setConflict] = useState(null);
  const [busy, setBusy] = useState(false);
  const [serverMissing, setServerMissing] = useState(false);
  const list = useTrackerList(authReady, setError, setServerMissing);
  const record = useTrackerRecord(setError, setServerMissing);
  const { current, setCurrent, close } = record;
  const setters = { setBusy, setError, setConflict, setServerMissing };

  /** An answer that carries the record replaces the one on screen when it is the same record. */
  const showIfOpen = (item) => {
    if (item) setCurrent((shown) => (shown && shown.id !== item.id ? shown : item));
  };

  const create = async (fields) => {
    const answer = await runWrite(
      () => postJSON(TRACKER_ROUTE, { fields }),
      writeOptions('The record could not be saved.'),
      setters
    );
    if (answer) {
      setCurrent(answer.item);
      list.reload();
    }
    return answer;
  };

  /**
   * A save of the record the form was opened on. `target` is that record's
   * id and etag as they were when Edit was pressed, never the record on
   * screen now: Back or Forward may have opened another record meanwhile,
   * and a **Checked today** may have moved the etag on, which must end in
   * the 409 and "Reload latest", not in the form's old values winning.
   */
  const update = async (fields, target = current) => {
    const answer = await runWrite(
      () => sendJSON(recordRoute(target.id), 'PUT', { fields, etag: target.etag }),
      writeOptions('The record could not be saved.'),
      setters
    );
    if (answer) showIfOpen(answer.item);
    if (answer && !answer.unchanged) list.reload();
    return answer;
  };

  const remove = async () => {
    const answer = await runWrite(
      () => sendJSON(recordRoute(current.id), 'DELETE', { etag: current.etag }),
      writeOptions('The record could not be deleted.'),
      setters
    );
    if (answer) {
      close();
      list.reload();
    }
    return Boolean(answer);
  };

  const addSpark = async (spark) => {
    const answer = await runWrite(
      () => postJSON(sparksRoute(current.id), { spark }),
      writeOptions('The spark could not be added.'),
      setters
    );
    if (answer) {
      showIfOpen(answer.item);
      list.reload();
    }
    return answer;
  };

  const removeSpark = async (sparkId) => {
    const answer = await runWrite(
      () => sendJSON(sparkRoute(current.id, sparkId), 'DELETE'),
      writeOptions('The spark could not be removed.'),
      setters
    );
    if (answer) {
      showIfOpen(answer.item);
      list.reload();
    }
    return answer;
  };

  /** **Checked today** on one voucher; `nextCheck` (YYYY-MM-DD) or nothing for 14 days on. */
  const checkPortal = async (recordId, voucherId, nextCheck = null) => {
    const answer = await runWrite(
      () => postJSON(portalCheckedRoute(recordId, voucherId), nextCheck ? { nextCheck } : {}),
      writeOptions('The portal check could not be recorded.'),
      setters
    );
    if (answer) {
      showIfOpen(answer.item);
      list.reload();
    }
    return answer;
  };

  const clearErrors = () => {
    setError(null);
    setConflict(null);
  };

  return {
    items: list.items,
    today: list.today,
    complete: list.complete,
    loading: list.loading,
    notProvisioned: list.notProvisioned,
    serverMissing,
    error,
    conflict,
    current,
    opening: record.opening,
    busy,
    reload: list.reload,
    open: record.open,
    close,
    create,
    update,
    remove,
    addSpark,
    removeSpark,
    checkPortal,
    clearErrors,
  };
}
