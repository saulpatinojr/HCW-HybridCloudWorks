/**
 * The style packs of Image prompts (functions/src/lib/style-packs/): the list,
 * and the calls that change it. Every change answers the whole list again, so
 * the page never shows a guess. A server that has no style packs yet answers
 * without a list, and `available` stays false.
 */
import { useCallback, useEffect, useState } from 'react';
import { getJSON, postJSON, sendJSON } from '@/lib/api';
import { readFileAsBase64 } from '@/lib/imageUpload';

const ROUTE = 'cms/style-packs';
const packRoute = (id) => `${ROUTE}/${encodeURIComponent(id)}`;

/** Why a zip cannot be sent, before it is; null when it can. */
export function zipProblem(file, maxBytes) {
  if (!/\.zip$/i.test(file?.name || '')) return 'Choose the .zip of a style pack.';
  if (file.size > maxBytes) return `That zip is larger than ${maxBytes / 1024 / 1024} MB.`;
  return null;
}

/** @param {() => void} [onChanged] - called after a change, so the sets above are read again */
export function useStylePacks(onChanged) {
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let live = true;
    getJSON(ROUTE)
      .then((answer) => live && setData(answer))
      .catch((err) => live && err?.status !== 404 && setError(err.message));
    return () => {
      live = false;
    };
  }, []);

  /** One change at a time. True once it has landed; the reason is in `error` when it has not. */
  const change = useCallback(
    async (work) => {
      setBusy(true);
      setError('');
      try {
        setData(await work());
        onChanged?.();
        return true;
      } catch (err) {
        setError(err.message || 'That did not work.');
        return false;
      } finally {
        setBusy(false);
      }
    },
    [onChanged]
  );

  const available = Array.isArray(data?.packs);
  return {
    available,
    packs: available ? data.packs : [],
    busy,
    error,
    upload: (file) => {
      const problem = zipProblem(file, data.maxBytes);
      if (problem) {
        setError(problem);
        return Promise.resolve(false);
      }
      return change(async () => postJSON(ROUTE, { dataBase64: await readFileAsBase64(file) }));
    },
    act: (id, action, version) => change(() => postJSON(packRoute(id), { action, version })),
    remove: (id) => change(() => sendJSON(packRoute(id), 'DELETE')),
    preview: (id, version) =>
      getJSON(`${packRoute(id)}/preview?version=${encodeURIComponent(version)}`),
  };
}
