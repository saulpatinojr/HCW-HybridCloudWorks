/**
 * The requests of an open entry's session profile (#2451): saving it, and its
 * sheet PDF (upload or replace, download, remove). Each write carries the
 * etag of the entry on screen, like the entry's own save, and answers the
 * whole entry with its new etag.
 *
 * A server that has the catalog and not yet the profile routes answers a
 * plain 404. That sets `missing`, which the profile's own part of the page
 * says in words; the rest of the page carries on.
 */
import { useCallback, useState } from 'react';
import { authedFetch, sendJSON } from '@/lib/api';
import { runWrite } from '@/lib/adminWrite';
import { profileRoute, sheetRoute, writeOptions } from './catalogModel';
import { fileToBase64, saveSheet, sheetProblem } from './sheetFile';

/** The file checked, then sent. A file that fails the check is refused before it is sent. */
async function sendSheet({ catalogId, etag }, file) {
  const problem = await sheetProblem(file);
  if (problem) throw new Error(problem);
  const contentBase64 = await fileToBase64(file);
  return sendJSON(sheetRoute(catalogId), 'PUT', { name: file.name, contentBase64, etag });
}

async function fetchSheet({ catalogId, profile }) {
  const response = await authedFetch(sheetRoute(catalogId), { method: 'GET' });
  saveSheet(await response.blob(), profile?.sheet?.name);
  return true;
}

export function useProfileWrites({ current, setCurrent, reloadList, setters }) {
  const [missing, setMissing] = useState(false);
  const clearMissing = useCallback(() => setMissing(false), []);

  /** One request with the page busy meanwhile. Null when it was refused. */
  const run = (call, fallback) =>
    runWrite(call, writeOptions(fallback), { ...setters, setServerMissing: setMissing });

  const write = async (call, fallback) => {
    const { catalogId } = current;
    const answer = await run(call, fallback);
    if (!answer) return null;
    // An upload can take a while: if another entry was opened meanwhile, it stays open.
    setCurrent((now) => (now?.catalogId === catalogId ? answer.item : now));
    if (!answer.unchanged) reloadList();
    return answer;
  };

  return {
    missing,
    clearMissing,
    save: (profile) =>
      write(
        () => sendJSON(profileRoute(current.catalogId), 'PUT', { profile, etag: current.etag }),
        'The session profile could not be saved.'
      ),
    uploadSheet: (file) =>
      write(() => sendSheet(current, file), 'The sheet PDF could not be stored.'),
    removeSheet: () =>
      write(
        () => sendJSON(sheetRoute(current.catalogId), 'DELETE', { etag: current.etag }),
        'The sheet PDF could not be removed.'
      ),
    downloadSheet: () => run(() => fetchSheet(current), 'The sheet PDF could not be downloaded.'),
  };
}
