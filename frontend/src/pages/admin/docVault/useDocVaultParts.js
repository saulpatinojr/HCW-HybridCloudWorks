/**
 * The parts useDocVault is built from: the list, the open document, and the
 * writes. Each was written inline in useDocVault.js until it grew too long
 * to follow; the rules in that file's header (etags on every write, a 412
 * kept as a conflict, nothing retried) are kept here unchanged.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { getJSON, postJSON, sendJSON } from '@/lib/api';
import {
  DOC_VAULT_ROUTE,
  docRoute,
  foldersFromAnswer,
  restoreVersionRoute,
  trashListRoute,
  untrashRoute,
  versionRoute,
} from './docVaultModel';

/** What the toast says for each way a save can end. */
const SAVED = {
  created: { title: 'Added to the vault', description: 'It is saved here and nowhere else.' },
  versioned: {
    title: 'Saved as a new version',
    description: 'The earlier text is kept in History.',
  },
  unchanged: { title: 'Nothing to save', description: 'The text is the same as the saved one.' },
  restored: { title: 'Brought back from Trash', description: 'It is in the vault again.' },
};

const RESTORED = 'The text it replaced is kept in History.';
/** Said as well when that version was in a folder that has been removed or renamed since (the server's `categoryKept`). */
export const FOLDER_KEPT =
  'The folder that version was in has been removed or renamed, so the document stays in the folder it is in now.';
const restoredWords = (answer) =>
  answer?.categoryKept === true ? `${RESTORED} ${FOLDER_KEPT}` : RESTORED;

export const NO_LIST = Object.freeze({
  documents: [],
  counts: {},
  folders: null,
  tags: [],
  total: 0,
  truncated: false,
});

const isConflict = (error) => error?.status === 412 || error?.code === 'CONFLICT';
const isNotProvisioned = (error) => error?.code === 'NOT_PROVISIONED';
const sentence = (error) => error?.message || 'Something went wrong; nothing was changed.';

/** The list as the page holds it, from the API's answer. */
const listFromAnswer = (answer) => ({
  documents: Array.isArray(answer?.documents) ? answer.documents : [],
  counts: answer?.counts ?? {},
  // Null from a server that cannot keep the owner's own folders yet.
  folders: foldersFromAnswer(answer?.folders),
  tags: Array.isArray(answer?.tags) ? answer.tags : [],
  total: Number(answer?.total) || 0,
  truncated: Boolean(answer?.truncated),
});

/** The documents of a view, loaded once auth is ready and again on demand. */
export function useVaultList(authReady, view) {
  const [list, setList] = useState(NO_LIST);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState(null);
  const [notProvisioned, setNotProvisioned] = useState(false);
  // The newest list request wins: a slow answer for a view the owner has
  // since left must not replace the one on screen.
  const listToken = useRef(0);

  const loadList = useCallback(async (which) => {
    const token = (listToken.current += 1);
    const latest = () => token === listToken.current;
    try {
      const answer = await getJSON(which === 'trash' ? trashListRoute : DOC_VAULT_ROUTE);
      if (!latest()) return;
      setList(listFromAnswer(answer));
      setListError(null);
      setNotProvisioned(false);
    } catch (error) {
      if (!latest()) return;
      if (isNotProvisioned(error)) setNotProvisioned(true);
      else setListError(sentence(error));
    } finally {
      if (latest()) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!authReady) return;
    // Started from an async function, as useDraftList does: the list's own
    // setState calls come after the request, not in the effect's body.
    (async () => {
      await loadList(view);
    })();
  }, [authReady, view, loadList]);

  const reload = useCallback(() => {
    setLoading(true);
    return loadList(view);
  }, [loadList, view]);

  return {
    list,
    loading,
    setLoading,
    listError,
    notProvisioned,
    setNotProvisioned,
    loadList,
    reload,
  };
}

/** The open document, its earlier versions, and an earlier version being looked at. */
export function useOpenDocument() {
  const [current, setCurrent] = useState(null);
  const [opening, setOpening] = useState(false);
  const [openError, setOpenError] = useState(null);
  const [preview, setPreview] = useState(null);
  // The newest open request wins, as the list's does.
  const openToken = useRef(0);

  /** Open a document with its earlier versions. Resolves to the document, or null if it did not open. */
  const open = useCallback(async (id) => {
    const token = (openToken.current += 1);
    setOpening(true);
    setOpenError(null);
    setPreview(null);
    try {
      const answer = await getJSON(docRoute(id));
      if (token !== openToken.current) return null;
      setCurrent({ document: answer.document, versions: answer.versions ?? [] });
      return answer.document;
    } catch (error) {
      if (token === openToken.current) {
        setCurrent(null);
        setOpenError(sentence(error));
      }
      return null;
    } finally {
      if (token === openToken.current) setOpening(false);
    }
  }, []);

  const close = useCallback(() => {
    openToken.current += 1;
    setCurrent(null);
    setPreview(null);
    setOpening(false);
    setOpenError(null);
  }, []);

  const closePreview = useCallback(() => setPreview(null), []);

  return {
    current,
    opening,
    openError,
    setOpenError,
    preview,
    setPreview,
    open,
    close,
    closePreview,
  };
}

/**
 * The writes on the open document (and the new one from the form), with the
 * busy name, the last refusal and any conflict. `listPart` and `docPart` are
 * what the two hooks above return; `view` and `toast` are the page's.
 */
export function useVaultWrites({ listPart, docPart, view, toast }) {
  const [busy, setBusy] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [conflict, setConflict] = useState(null);
  const { current, open, close, setPreview } = docPart;
  const { loadList, setNotProvisioned } = listPart;

  /** Look at an earlier version (with its text) without changing anything. */
  const viewVersion = useCallback(
    async (version) => {
      if (current) {
        setActionError(null);
        try {
          const answer = await getJSON(versionRoute(current.document.id, version));
          setPreview(answer.version);
        } catch (error) {
          setActionError(sentence(error));
        }
      }
    },
    [current, setPreview]
  );

  /**
   * One write. `onDone` gets the API's answer and returns what the write
   * resolves to; a refusal is shown, never retried, and resolves to null.
   */
  const runWrite = useCallback(
    async (name, write, onDone) => {
      setBusy(name);
      setActionError(null);
      try {
        const answer = await write();
        setConflict(null);
        return await onDone(answer);
      } catch (error) {
        if (isConflict(error)) setConflict(sentence(error));
        else if (isNotProvisioned(error)) setNotProvisioned(true);
        else setActionError(sentence(error));
        return null;
      } finally {
        setBusy(null);
      }
    },
    [setNotProvisioned]
  );

  /** After a write that changed the open document: show it, with its versions, and refresh the list. */
  const showSaved = useCallback(
    async (answer, message) => {
      await open(answer.document.id);
      loadList(view);
      if (message) toast(message);
      return answer;
    },
    [open, loadList, view, toast]
  );

  /**
   * After a write that took a document out of this view: refresh, and say so.
   * The open document is closed only when it is the one that went; a write on
   * a list row leaves a different open document alone.
   */
  const showRemoved = (message, value, row) => {
    if (!row || current?.document.id === row.id) close();
    loadList(view);
    toast(message);
    return value;
  };

  // A write acts on the open document, or on the list row it is handed
  // (the row carries the same id and etag). Anything else passed in, such as
  // a click event from a button wired straight to the write, is not a row.
  const rowOf = (row) => (row && typeof row.id === 'string' ? row : null);
  const subject = (row) => rowOf(row) ?? current?.document ?? null;
  const target = (row) => docRoute(subject(row).id);
  const etag = (row) => subject(row).etag;
  /** A write on a document, or nothing at all when there is neither a row nor an open document. */
  const onSubject = (row, run) => (subject(row) ? run() : Promise.resolve(null));

  /** A document pasted into the form: new, or the next version of the one with this title. */
  const create = (fields) =>
    runWrite(
      'save',
      () => postJSON(DOC_VAULT_ROUTE, { fields }),
      (answer) => showSaved(answer, SAVED[answer.outcome])
    );

  /** An edit of the open document. */
  const update = (fields) =>
    runWrite(
      'save',
      () => sendJSON(target(), 'PUT', { fields, etag: etag() }),
      (answer) => showSaved(answer, SAVED[answer.outcome])
    );

  /** Make an earlier version the newest. */
  const restoreVersion = (version) =>
    runWrite(
      'restore',
      () => postJSON(restoreVersionRoute(current.document.id), { version, etag: etag() }),
      (answer) =>
        showSaved(answer, {
          title: `Version ${version} is the newest again`,
          description: restoredWords(answer),
        })
    );

  /** Move the open document, or the row given, to Trash. */
  const moveToTrash = (row) =>
    onSubject(row, () =>
      runWrite(
        'trash',
        () => sendJSON(target(row), 'DELETE', { etag: etag(row) }),
        () =>
          showRemoved(
            { title: 'Moved to Trash', description: `You can put it back for 30 days.` },
            true,
            rowOf(row)
          )
      )
    );

  /** Take the open document, or the row given, out of Trash. */
  const putBack = (row) =>
    onSubject(row, () =>
      runWrite(
        'untrash',
        () => postJSON(untrashRoute(subject(row).id), { etag: etag(row) }),
        (answer) =>
          showRemoved(
            { title: 'Put back', description: 'It is in the vault again, with its history.' },
            answer,
            rowOf(row)
          )
      )
    );

  /** Remove the open document, or the row given, which is in Trash, for good. */
  const deleteForever = (row) =>
    onSubject(row, () =>
      runWrite(
        'forever',
        () => sendJSON(target(row), 'DELETE', { etag: etag(row), permanent: true }),
        () =>
          showRemoved(
            {
              title: 'Deleted for good',
              description:
                'The document, its history and its attached files are gone from the vault. Backup copies of the text are kept for up to 35 days, and of the attached files for up to about 37 days, then deleted automatically.',
            },
            true,
            rowOf(row)
          )
      )
    );

  const clearWriteErrors = useCallback(() => {
    setActionError(null);
    setConflict(null);
  }, []);

  return {
    busy,
    actionError,
    conflict,
    clearWriteErrors,
    viewVersion,
    create,
    update,
    restoreVersion,
    moveToTrash,
    putBack,
    deleteForever,
  };
}
