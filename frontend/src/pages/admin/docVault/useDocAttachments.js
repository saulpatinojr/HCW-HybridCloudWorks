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
import { useCallback, useEffect, useRef, useState } from 'react';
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

const sentence = (error) => error?.message || 'Something went wrong; nothing was changed.';

/** A 404 from a server that has no attachments route: no refusal code of the API's own. */
export const routeMissing = (error) => error?.status === 404 && !error?.code;

const EMPTY = { attachments: [], limit: MAX_ATTACHMENTS, maxBytes: MAX_ATTACHMENT_BYTES };

/**
 * One document's files. The panel is keyed by the document's id
 * (DocViewer.jsx), so another document starts this hook afresh; an answer
 * that arrives after the panel has gone, or after a newer list request, is
 * dropped.
 * @param {string} documentId the open document
 * @param {{ toast?: (message: object) => void }} [deps]
 */
export function useDocAttachments(documentId, { toast } = {}) {
  const [state, setState] = useState({ status: 'loading', ...EMPTY, error: null });
  const [busy, setBusy] = useState(null); // 'upload', or the id of the file being read or removed
  const [problem, setProblem] = useState(null);
  const token = useRef(0);
  const alive = useRef(true);

  const fetchList = useCallback(async () => {
    const mine = (token.current += 1);
    try {
      const answer = await getJSON(attachmentsRoute(documentId));
      if (mine !== token.current || !alive.current) return;
      setState({
        status: 'ready',
        attachments: Array.isArray(answer?.attachments) ? answer.attachments : [],
        limit: Number.isFinite(answer?.limit) ? answer.limit : MAX_ATTACHMENTS,
        maxBytes: Number.isFinite(answer?.maxBytes) ? answer.maxBytes : MAX_ATTACHMENT_BYTES,
        error: null,
      });
    } catch (error) {
      if (mine !== token.current || !alive.current) return;
      setState({
        status: routeMissing(error) ? 'unavailable' : 'error',
        ...EMPTY,
        error: routeMissing(error) ? null : sentence(error),
      });
    }
  }, [documentId]);

  useEffect(() => {
    alive.current = true;
    // Started from an async function, as useVaultList does: the list's own
    // setState calls come after the request, not in the effect's body.
    (async () => {
      await fetchList();
    })();
    return () => {
      alive.current = false;
    };
  }, [fetchList]);

  /** Read the list again (the Try again button). */
  const reload = useCallback(() => {
    setState((before) => ({ ...before, status: 'loading', error: null }));
    return fetchList();
  }, [fetchList]);

  /** Check and send one chosen file. Resolves to true when it was attached. */
  const attach = useCallback(
    async (file) => {
      if (!file) return false;
      setProblem(null);
      const why = await attachmentProblem(file, {
        count: state.attachments.length,
        limit: state.limit,
        maxBytes: state.maxBytes,
      });
      if (why) {
        setProblem(why);
        return false;
      }
      setBusy('upload');
      try {
        const dataBase64 = await fileToBase64(file);
        const answer = await postJSON(attachmentsRoute(documentId), {
          filename: file.name,
          dataBase64,
        });
        if (!alive.current) return false;
        setState((before) => ({
          ...before,
          attachments: [...before.attachments, answer.attachment].filter(Boolean),
        }));
        toast?.({
          title: 'File attached',
          description: 'It is kept privately with this document.',
        });
        return true;
      } catch (error) {
        if (!alive.current) return false;
        if (routeMissing(error)) setState({ status: 'unavailable', ...EMPTY, error: null });
        else setProblem(sentence(error));
        return false;
      } finally {
        if (alive.current) setBusy(null);
      }
    },
    [documentId, state.attachments.length, state.limit, state.maxBytes, toast]
  );

  /** Fetch one file and hand it to the browser's download. */
  const download = useCallback(
    async (attachment) => {
      setProblem(null);
      setBusy(attachment.id);
      try {
        const response = await authedFetch(attachmentRoute(documentId, attachment.id), {
          method: 'GET',
        });
        // Named from the list the server answered, cleaned; never from the response's headers.
        saveBlob(await response.blob(), attachmentFileName(attachment));
      } catch (error) {
        if (alive.current) setProblem(sentence(error));
      } finally {
        if (alive.current) setBusy(null);
      }
    },
    [documentId]
  );

  /** Remove one file. Resolves to true when it is gone. */
  const remove = useCallback(
    async (attachment) => {
      setProblem(null);
      setBusy(attachment.id);
      try {
        await sendJSON(attachmentRoute(documentId, attachment.id), 'DELETE');
        if (!alive.current) return false;
        setState((before) => ({
          ...before,
          attachments: before.attachments.filter((item) => item.id !== attachment.id),
        }));
        toast?.({ title: 'File removed' });
        return true;
      } catch (error) {
        if (alive.current) setProblem(sentence(error));
        return false;
      } finally {
        if (alive.current) setBusy(null);
      }
    },
    [documentId, toast]
  );

  return {
    ...state,
    busy,
    problem,
    clearProblem: () => setProblem(null),
    reload,
    attach,
    download,
    remove,
  };
}
