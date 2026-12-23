/**
 * The files attached to the open document (owner decision 2026-12-05): the
 * list, attaching one, downloading one and removing one, through
 * cms/doc-vault/{id}/attachments.
 *
 * The website goes live when it merges and the server only when the owner
 * runs its deploy, so this must work against a server that has no such route
 * yet. That server answers the list with a plain 404 and no refusal code;
 * the panel then says attached files are not available yet, and the rest of
 * the page carries on as before. A 404 with a code is the server's own
 * answer (the document went), and is shown as what it says.
 *
 * A file's bytes are read only to send them or to save them, and are never
 * kept in state.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { authedFetch, getJSON, postJSON, sendJSON } from '@/lib/api';
import {
  MAX_ATTACHMENTS,
  MAX_ATTACHMENT_BYTES,
  attachmentProblem,
  attachmentRoute,
  attachmentsRoute,
  fileToBase64,
} from './attachmentsModel';
import { attachmentFileName, saveBlob } from './saveBlob';

/** Said when the browser could not read the chosen file. */
export const UNREADABLE = 'This file could not be read.';

const sentence = (error) => error?.message || 'Something went wrong; nothing was changed.';

/** A 404 from a server that has no attachments route: no refusal code of the API's own. */
export const routeMissing = (error) => error?.status === 404 && !error?.code;

const EMPTY = { attachments: [], limit: MAX_ATTACHMENTS, maxBytes: MAX_ATTACHMENT_BYTES };

/** The panel's state from the list the server answered, each part defaulted when it is missing. */
export function listState(answer) {
  return {
    status: 'ready',
    attachments: Array.isArray(answer?.attachments) ? answer.attachments : [],
    limit: Number.isFinite(answer?.limit) ? answer.limit : MAX_ATTACHMENTS,
    maxBytes: Number.isFinite(answer?.maxBytes) ? answer.maxBytes : MAX_ATTACHMENT_BYTES,
    error: null,
  };
}

/** The panel's state when the list could not be read. */
export function failedListState(error) {
  const missing = routeMissing(error);
  return {
    status: missing ? 'unavailable' : 'error',
    ...EMPTY,
    error: missing ? null : sentence(error),
  };
}

/**
 * The list: read when the panel opens and again on reload. An answer that
 * arrives after the panel has gone, or after a newer request, is dropped.
 */
function useAttachmentList(documentId, aliveRef) {
  const [state, setState] = useState({ status: 'loading', ...EMPTY, error: null });
  const token = useRef(0);

  const fetchList = useCallback(async () => {
    const mine = (token.current += 1);
    const current = () => mine === token.current && aliveRef.current;
    try {
      const answer = await getJSON(attachmentsRoute(documentId));
      if (current()) setState(listState(answer));
    } catch (error) {
      if (current()) setState(failedListState(error));
    }
  }, [documentId, aliveRef]);

  useEffect(() => {
    aliveRef.current = true;
    // Started from an async function, as useVaultList does: the list's own
    // setState calls come after the request, not in the effect's body.
    (async () => {
      await fetchList();
    })();
    return () => {
      aliveRef.current = false;
    };
  }, [fetchList, aliveRef]);

  /** Read the list again (the Try again button). */
  const reload = useCallback(() => {
    setState((before) => ({ ...before, status: 'loading', error: null }));
    return fetchList();
  }, [fetchList]);

  return { state, setState, reload };
}

/**
 * Runs one request with `busy` set to `id` and any earlier problem cleared.
 * A failure becomes the problem sentence, or goes to `onError` when given;
 * nothing is set once the panel has gone. Resolves to what `request` answers,
 * or false when it failed.
 */
async function busyWhile({ alive, setBusy, setProblem }, id, request, onError) {
  setBusy(id);
  try {
    return await request();
  } catch (error) {
    if (alive.current) (onError ?? ((failed) => setProblem(sentence(failed))))(error);
    return false;
  } finally {
    if (alive.current) setBusy(null);
  }
}

/** Check and send one chosen file. Resolves to true when it was attached. */
function useAttach(documentId, { state, setState, toast, work }) {
  const count = state.attachments.length;
  const { limit, maxBytes } = state;
  return useCallback(
    async (file) => {
      if (!file) return false;
      work.setProblem(null);
      // Reading the first bytes can fail (the file moved, or the browser refused it).
      const why = await attachmentProblem(file, { count, limit, maxBytes }).catch(() => UNREADABLE);
      if (why) {
        work.setProblem(why);
        return false;
      }
      const send = async () => {
        const dataBase64 = await fileToBase64(file);
        const answer = await postJSON(attachmentsRoute(documentId), {
          filename: file.name,
          dataBase64,
        });
        if (!work.alive.current) return false;
        setState((before) => ({
          ...before,
          attachments: [...before.attachments, answer.attachment].filter(Boolean),
        }));
        toast?.({
          title: 'File attached',
          description: 'It is kept privately with this document.',
        });
        return true;
      };
      const failed = (error) => {
        if (routeMissing(error)) setState({ status: 'unavailable', ...EMPTY, error: null });
        else work.setProblem(sentence(error));
      };
      return busyWhile(work, 'upload', send, failed);
    },
    [documentId, count, limit, maxBytes, setState, toast, work]
  );
}

/** Fetch one file and hand it to the browser's download. */
function useDownload(documentId, work) {
  return useCallback(
    async (attachment) => {
      work.setProblem(null);
      await busyWhile(work, attachment.id, async () => {
        const response = await authedFetch(attachmentRoute(documentId, attachment.id), {
          method: 'GET',
        });
        // Named from the list the server answered, cleaned; never from the response's headers.
        saveBlob(await response.blob(), attachmentFileName(attachment));
      });
    },
    [documentId, work]
  );
}

/** Fetch one file's bytes, to show it on the page. */
const useRead = (documentId) =>
  useCallback(
    async (attachment) => {
      const response = await authedFetch(attachmentRoute(documentId, attachment.id), {
        method: 'GET',
      });
      return response.blob();
    },
    [documentId]
  );

/** Remove one file. Resolves to true when it is gone. */
function useRemove(documentId, { setState, toast, work }) {
  return useCallback(
    async (attachment) => {
      work.setProblem(null);
      return busyWhile(work, attachment.id, async () => {
        await sendJSON(attachmentRoute(documentId, attachment.id), 'DELETE');
        if (!work.alive.current) return false;
        setState((before) => ({
          ...before,
          attachments: before.attachments.filter((item) => item.id !== attachment.id),
        }));
        toast?.({ title: 'File removed' });
        return true;
      });
    },
    [documentId, setState, toast, work]
  );
}

/**
 * One document's files. The panel is keyed by the document's id
 * (DocViewer.jsx), so another document starts this hook afresh; an answer
 * that arrives after the panel has gone, or after a newer list request, is
 * dropped.
 * @param {string} documentId the open document
 * @param {{ toast?: (message: object) => void }} [deps]
 */
export function useDocAttachments(documentId, { toast } = {}) {
  const [busy, setBusy] = useState(null); // 'upload', or the id of the file being read or removed
  const [problem, setProblem] = useState(null);
  const alive = useRef(true);
  const work = useMemo(() => ({ alive, setBusy, setProblem }), []);
  const { state, setState, reload } = useAttachmentList(documentId, alive);

  return {
    ...state,
    busy,
    problem,
    clearProblem: () => setProblem(null),
    reload,
    attach: useAttach(documentId, { state, setState, toast, work }),
    read: useRead(documentId),
    download: useDownload(documentId, work),
    remove: useRemove(documentId, { setState, toast, work }),
  };
}
