/**
 * The list of stored files, read once for a screen that picks from it, with
 * storing a new one. `status`:
 *
 *   loading      being read
 *   ready        `files` is the list of stored files, `documents` the text
 *                documents (null from a server that does not list them), and
 *                `rows` both together, newest first, for a list to draw
 *   unavailable  the live server has no such route yet
 *   denied       this admin's role may not open the vault (it needs publisher)
 *   error        the read failed; `error` says why and `reload` tries again
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MAX_ATTACHMENT_BYTES } from '@/pages/admin/docVault/attachmentsModel';
import { filesRouteMissing, libraryRows, loadVaultFiles, storeVaultFile } from './vaultFiles';

const EMPTY = { files: [], documents: null, truncated: false, maxBytes: MAX_ATTACHMENT_BYTES };

function failedState(error) {
  if (filesRouteMissing(error)) return { status: 'unavailable', ...EMPTY, error: null };
  if (error?.status === 403) return { status: 'denied', ...EMPTY, error: null };
  return {
    status: 'error',
    ...EMPTY,
    error: error?.message || 'The stored files could not be read.',
  };
}

/** @param {{ enabled?: boolean }} [options] `enabled` false reads nothing until it turns true */
export default function useVaultFiles({ enabled = true } = {}) {
  const [state, setState] = useState({ status: 'loading', ...EMPTY, error: null });
  // The newest request wins, and none lands after the screen has gone.
  const token = useRef(0);

  const read = useCallback(async () => {
    const mine = (token.current += 1);
    let next;
    try {
      next = { status: 'ready', ...(await loadVaultFiles()), error: null };
    } catch (error) {
      next = failedState(error);
    }
    if (mine === token.current) setState(next);
  }, []);

  useEffect(() => {
    if (!enabled) return undefined;
    (async () => {
      await read();
    })();
    return () => {
      token.current += 1;
    };
  }, [enabled, read]);

  const reload = useCallback(() => {
    setState((before) => ({ ...before, status: 'loading', error: null }));
    return read();
  }, [read]);

  const { maxBytes } = state;
  /** Store one file and add it to the list. Resolves to the API's answer; throws a sentence. */
  const store = useCallback(
    async (file, options) => {
      const answer = await storeVaultFile(file, { maxBytes, ...options });
      setState((before) => ({
        ...before,
        files: [answer.file, ...before.files.filter((held) => held.id !== answer.file.id)],
      }));
      return answer;
    },
    [maxBytes]
  );

  const { files, documents } = state;
  const rows = useMemo(() => libraryRows({ files, documents }), [files, documents]);

  return { ...state, rows, reload, store };
}
