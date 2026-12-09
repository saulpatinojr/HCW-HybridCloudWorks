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

export function useCatalog({ authReady }) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [notProvisioned, setNotProvisioned] = useState(false);
  const [error, setError] = useState(null);
  const [conflict, setConflict] = useState(null);
  const [current, setCurrent] = useState(null);
  const [opening, setOpening] = useState(false);
  const [busy, setBusy] = useState(false);
  const latestOpen = useRef(0);

  // The newest list request wins: a slow answer must not replace a newer one.
  const listToken = useRef(0);

  const loadList = useCallback(async () => {
    const token = (listToken.current += 1);
    const latest = () => token === listToken.current;
    try {
      const answer = await getJSON(CATALOG_ROUTE);
      if (!latest()) return;
      setItems(answer.items || []);
      setNotProvisioned(false);
    } catch (e) {
      if (!latest()) return;
      if (isNotProvisioned(e)) setNotProvisioned(true);
      else setError(sentence(e, 'The catalog could not be loaded.'));
    } finally {
      if (latest()) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!authReady) return;
    // Started from an async function, as the Doc Vault's list does: the
    // list's own setState calls come after the request, not in the effect.
    (async () => {
      await loadList();
    })();
  }, [authReady, loadList]);

  const reload = useCallback(() => {
    setLoading(true);
    return loadList();
  }, [loadList]);

  const open = useCallback(async (catalogId) => {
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
  }, []);

  const close = useCallback(() => {
    latestOpen.current += 1;
    setCurrent(null);
    setOpening(false);
  }, []);

  /** Run one write; answers the saved item, or null when it was refused. */
  const write = async (call, fallback) => {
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
  };

  const create = async (catalogId, fields) => {
    const answer = await write(
      () => postJSON(CATALOG_ROUTE, { catalogId, fields }),
      'The entry could not be saved.'
    );
    if (!answer) return null;
    setCurrent(answer.item);
    reload();
    return answer;
  };

  const update = async (fields) => {
    const answer = await write(
      () => sendJSON(entryRoute(current.catalogId), 'PUT', { fields, etag: current.etag }),
      'The entry could not be saved.'
    );
    if (!answer) return null;
    setCurrent(answer.item);
    if (!answer.unchanged) reload();
    return answer;
  };

  const remove = async () => {
    const answer = await write(
      () => sendJSON(entryRoute(current.catalogId), 'DELETE', { etag: current.etag }),
      'The entry could not be deleted.'
    );
    if (!answer) return false;
    close();
    reload();
    return true;
  };

  const clearErrors = () => {
    setError(null);
    setConflict(null);
  };

  return {
    items,
    loading,
    notProvisioned,
    error,
    conflict,
    current,
    opening,
    busy,
    reload,
    open,
    close,
    create,
    update,
    remove,
    clearErrors,
  };
}
