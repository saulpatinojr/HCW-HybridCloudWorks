/**
 * The Session Catalog page's data (#2161): the list, the open entry and the
 * writes. A save and a delete carry the etag of the entry on screen; the API
 * answers 412 (code CONFLICT) when another tab saved first, and the page
 * keeps the owner's text and offers a reload. Nothing here retries a write.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { getJSON, postJSON, sendJSON } from '@/lib/api';
import { CATALOG_ROUTE, entryRoute } from './catalogModel';

const isNotProvisioned = (error) => error?.code === 'NOT_PROVISIONED';
const isConflict = (error) => error?.status === 412 || error?.code === 'CONFLICT';
const sentence = (error, fallback) => error?.message || fallback;

/**
 * Run one write: the page is busy meanwhile and the old messages go. Answers
 * the API's answer, or null when it was refused (a 412 becomes `conflict`).
 */
async function runWrite(call, fallback, { setBusy, setError, setConflict }) {
  setBusy(true);
  setError(null);
  setConflict(null);
  try {
    return await call();
  } catch (e) {
    if (isConflict(e)) setConflict(sentence(e, 'This entry was changed somewhere else.'));
    else setError(sentence(e, fallback));
    return null;
  } finally {
    setBusy(false);
  }
}

/** A list answer (or its failure) as the list's state. */
function applyList(answer, failure, { setItems, setNotProvisioned, setError }) {
  if (!failure) {
    setItems(answer.items || []);
    setNotProvisioned(false);
  } else if (isNotProvisioned(failure)) setNotProvisioned(true);
  else setError(sentence(failure, 'The catalog could not be loaded.'));
}

/** The list. The newest request wins: a slow answer must not replace a newer one. */
function useCatalogList(authReady, setError) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [notProvisioned, setNotProvisioned] = useState(false);
  const listToken = useRef(0);

  const loadList = useCallback(async () => {
    const token = (listToken.current += 1);
    let answer = null;
    let failure = null;
    try {
      answer = await getJSON(CATALOG_ROUTE);
    } catch (e) {
      failure = e;
    }
    if (token !== listToken.current) return;
    applyList(answer, failure, { setItems, setNotProvisioned, setError });
    setLoading(false);
  }, [setError]);

  useEffect(() => {
    // Started from an async function, as the Doc Vault's list does: the
    // list's own setState calls come after the request, not in the effect.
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

  return { items, loading, notProvisioned, reload };
}

/** The open entry. Only the newest open counts; closing drops any still on its way. */
function useCatalogEntry(setError) {
  const [current, setCurrent] = useState(null);
  const [opening, setOpening] = useState(false);
  const latestOpen = useRef(0);

  const open = useCallback(
    async (catalogId) => {
      const ticket = ++latestOpen.current;
      setOpening(true);
      setError(null);
      try {
        const answer = await getJSON(entryRoute(catalogId));
        if (ticket === latestOpen.current) setCurrent(answer.item);
      } catch (e) {
        if (ticket === latestOpen.current) setError(sentence(e, 'The entry could not be opened.'));
      } finally {
        if (ticket === latestOpen.current) setOpening(false);
      }
    },
    [setError]
  );

  const close = useCallback(() => {
    latestOpen.current += 1;
    setCurrent(null);
    setOpening(false);
  }, []);

  return { current, setCurrent, opening, open, close };
}

export function useCatalog({ authReady }) {
  const [error, setError] = useState(null);
  const [conflict, setConflict] = useState(null);
  const [busy, setBusy] = useState(false);
  const list = useCatalogList(authReady, setError);
  const entry = useCatalogEntry(setError);
  const { current, setCurrent, close } = entry;
  const setters = { setBusy, setError, setConflict };

  const create = async (catalogId, fields) => {
    const answer = await runWrite(
      () => postJSON(CATALOG_ROUTE, { catalogId, fields }),
      'The entry could not be saved.',
      setters
    );
    if (answer) {
      setCurrent(answer.item);
      list.reload();
    }
    return answer;
  };

  const update = async (fields) => {
    const answer = await runWrite(
      () => sendJSON(entryRoute(current.catalogId), 'PUT', { fields, etag: current.etag }),
      'The entry could not be saved.',
      setters
    );
    if (answer) setCurrent(answer.item);
    if (answer && !answer.unchanged) list.reload();
    return answer;
  };

  const remove = async () => {
    const answer = await runWrite(
      () => sendJSON(entryRoute(current.catalogId), 'DELETE', { etag: current.etag }),
      'The entry could not be deleted.',
      setters
    );
    if (answer) {
      close();
      list.reload();
    }
    return Boolean(answer);
  };

  const clearErrors = () => {
    setError(null);
    setConflict(null);
  };

  return {
    items: list.items,
    loading: list.loading,
    notProvisioned: list.notProvisioned,
    error,
    conflict,
    current,
    opening: entry.opening,
    busy,
    reload: list.reload,
    open: entry.open,
    close,
    create,
    update,
    remove,
    clearErrors,
  };
}
