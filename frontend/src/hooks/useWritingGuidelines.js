/**
 * The owner's writing guidelines (functions/src/lib/writing-guidelines/): the
 * three files, who reads them, and the calls that change one. Every change
 * answers the whole page again, so nothing here is a guess. A server from
 * before them answers 404, and `needsDeploy` says so.
 */
import { useCallback, useEffect, useState } from 'react';
import { getJSON, postJSON } from '@/lib/api';

const ROUTE = 'cms/writing-guidelines';
const fileRoute = (id) => `${ROUTE}/${encodeURIComponent(id)}`;

/** Why a file cannot be sent, before it is; null when it can. */
export function fileProblem(file, maxChars) {
  if (!/\.(md|markdown|txt)$/i.test(file?.name || '')) return 'Choose a Markdown file (.md).';
  // Four bytes is the longest a character gets; the server counts the characters.
  if (file.size > maxChars * 4) return `That file is larger than ${maxChars} characters.`;
  return null;
}

export function useWritingGuidelines() {
  const [data, setData] = useState(null);
  const [needsDeploy, setNeedsDeploy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let live = true;
    getJSON(ROUTE)
      .then((answer) => live && setData(answer))
      .catch((err) => {
        if (!live) return;
        if (err?.status === 404) setNeedsDeploy(true);
        else setError(err.message);
      });
    return () => {
      live = false;
    };
  }, []);

  /** One change at a time. True once it has landed; the reason is in `error` when it has not. */
  const change = useCallback(async (file, body) => {
    setBusy(true);
    setError('');
    try {
      setData(await postJSON(fileRoute(file.id), { ...body, basedOn: file.etag }));
      return true;
    } catch (err) {
      setError(err.message || 'That did not work.');
      return false;
    } finally {
      setBusy(false);
    }
  }, []);

  const save = (file, text) => change(file, { action: 'save', text });

  return {
    files: Array.isArray(data?.files) ? data.files : [],
    readers: Array.isArray(data?.readers) ? data.readers : [],
    needsDeploy,
    busy,
    error,
    save,
    upload: async (file, picked) => {
      const problem = fileProblem(picked, data.maxChars);
      if (problem) {
        setError(problem);
        return false;
      }
      try {
        return await save(file, await picked.text());
      } catch {
        setError(`${picked.name} could not be read from your computer.`);
        return false;
      }
    },
    use: (file, version) => change(file, { action: 'use', version }),
    stop: (file) => change(file, { action: 'stop' }),
    /** The text of a version, or null with the reason in `error`. */
    textOf: async (file, version) => {
      setError('');
      if (version === file.active) return file.text;
      try {
        return (await getJSON(`${fileRoute(file.id)}?version=${version}`)).text;
      } catch (err) {
        setError(err.message || 'That version could not be read.');
        return null;
      }
    },
  };
}
