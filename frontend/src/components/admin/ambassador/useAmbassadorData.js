/**
 * The Ambassador hub's three reads and every write (ADR 0033 §4), through the
 * shared `useGuardedLoad` and `useWriteGuard` (§2). Programs, applications
 * and evidence are read once, here on the page, because every tab shows a
 * view of them; a write re-reads the list it changed through the generation
 * guard and resolves to the saved item, or null when refused (the toast says
 * why).
 *
 * NOT PROVISIONED. Until `terraform apply` creates the `ambassador`
 * container the API answers 503 `{ code: 'NOT_PROVISIONED' }`; the error
 * code travels on the thrown error (lib/api.js) and through
 * `useGuardedLoad.errorCode`, and the page renders that one state instead of
 * three failed tabs (ADR 0033 §6 item 4).
 */

import { useCallback, useMemo } from 'react';
import { getJSON, postJSON, sendJSON } from '@/lib/api';
import useGuardedLoad from '@/components/admin/shared/useGuardedLoad';
import useWriteGuard from '@/components/admin/shared/useWriteGuard';
import { ATTACH_WORDS, attachAgainWords, isStaleCopy } from './attachRecords';
import useOwnRead from './useOwnRead';

export const NOT_PROVISIONED = 'NOT_PROVISIONED';
const BASE = 'cms/ambassador';
const NO_ROWS = Object.freeze([]);

const loadPrograms = async () => (await getJSON(`${BASE}/programs`)).items || [];
const loadApplications = async () => (await getJSON(`${BASE}/applications`)).items || [];
const loadEvidence = async () => (await getJSON(`${BASE}/evidence`)).items || [];

// Module-level, not built per render: useGuardedLoad re-arms its effect when
// describeError changes identity, and a fresh closure every render is a read
// loop (the Ambassador page fetched without end until these were hoisted).
const describe = (what) => (err) =>
  err?.code === NOT_PROVISIONED
    ? 'The ambassador container has not been provisioned yet.'
    : `Failed to load ${what}: ${err?.message}`;
const describePrograms = describe('programs');
const describeApplications = describe('applications');
const describeEvidence = describe('evidence');

/**
 * One guarded write: claim the row (or the kind, for a create), send, toast
 * the outcome, re-read the list, release. Resolves to the response's item
 * (or the whole body for an import), or null when the write was refused or
 * one to the same row is already out.
 *
 * `pick` is also given what the re-read answered, for the one write that
 * hands its re-read rows on. `explain` words a refusal when the error's own
 * sentence is not enough to say what to do next. With `refreshOnStale`, a
 * refusal because the page's copy is older than what is stored re-reads the
 * list too, so the page shows what is stored before the owner tries again.
 * `recover` may answer a refusal with a value of its own, and the write then
 * resolves to that, after a re-read and with no failure said.
 */
async function guardedWrite({ claim, release, toast }, key, send, options) {
  const { refresh, success, failure, explain, recover, refreshOnStale = false } = options;
  const { pick = (body) => body.item ?? body } = options;
  if (!claim(key)) return null;
  try {
    const body = await send();
    if (success) toast?.({ title: success });
    return pick(body, await refresh());
  } catch (err) {
    const recovered = recover?.(err);
    if (recovered) {
      await refresh();
      return recovered;
    }
    if (refreshOnStale && isStaleCopy(err)) await refresh();
    toast?.({
      title: failure,
      description: explain ? explain(err) : err?.message,
      variant: 'destructive',
    });
    return null;
  } finally {
    release(key);
  }
}

// The evidence import and the save of one application. Each is sent by two
// of the writes below, which differ in their words and in what they hand back.
const importRecords = (write, { sourceModule, ids, programIds }, options) =>
  write(
    `import:${sourceModule}`,
    () => postJSON(`${BASE}/evidence/import`, { sourceModule, ids, programIds }),
    options
  );
/**
 * A save of one application. With `etag`, the version of the application
 * the page read, the save names it (If-Match), and the server refuses it
 * when another tab or window has saved since (#1983): the attached list is
 * saved whole, so a save from an older copy would drop what the other one
 * attached. The list is then read again and the refusal says so. A server
 * that does not read If-Match yet saves as it always has.
 */
const saveApplication = (write, id, body, options) => {
  const { etag, changedWords = ATTACH_WORDS.changed } = options;
  const path = `${BASE}/applications/${encodeURIComponent(id)}`;
  if (!etag) return write(id, () => sendJSON(path, 'PATCH', body), options);
  return write(id, () => sendJSON(path, 'PATCH', body, { headers: { 'If-Match': etag } }), {
    ...options,
    refreshOnStale: true,
    explain: (err) => {
      if (isStaleCopy(err)) return changedWords;
      return options.explain ? options.explain(err) : err?.message;
    },
  });
};

/** Two reads at once; resolves to what the first answered. */
const bothRead = (first, second) => () => Promise.all([first(), second()]).then(([rows]) => rows);

export default function useAmbassadorData(authReady, { toast } = {}) {
  const programs = useGuardedLoad(loadPrograms, {
    enabled: authReady,
    empty: NO_ROWS,
    describeError: describePrograms,
  });
  const applications = useGuardedLoad(loadApplications, {
    enabled: authReady,
    empty: NO_ROWS,
    describeError: describeApplications,
  });
  // The evidence list's loader goes through useOwnRead, so that the first step
  // of "Attach from Pages" can be given the rows of its own re-read.
  const { load: loadOwnEvidence, rowsOf: ownEvidenceRows } = useOwnRead(loadEvidence);
  const evidence = useGuardedLoad(loadOwnEvidence, {
    enabled: authReady,
    empty: NO_ROWS,
    describeError: describeEvidence,
  });
  const { busyIds, claim, release, isBusy } = useWriteGuard();

  const notProvisioned = [programs, applications, evidence].some(
    (read) => read.errorCode === NOT_PROVISIONED
  );

  const write = useCallback(
    (key, send, options) => guardedWrite({ claim, release, toast }, key, send, options),
    [claim, release, toast]
  );

  const refreshApplications = applications.refresh;
  const refreshPrograms = programs.refresh;
  // A program's state is worked out from its application, so a save of one
  // reads both lists again; it resolves to the applications, as before.
  const refreshStates = useMemo(
    () => bothRead(refreshApplications, refreshPrograms),
    [refreshApplications, refreshPrograms]
  );
  const refreshEvidence = evidence.refresh;
  // An application's completion percentage counts the evidence on file, so a
  // change to the evidence reads the applications again too.
  const refreshEvidenceAndStates = useMemo(
    () => bothRead(refreshEvidence, refreshApplications),
    [refreshEvidence, refreshApplications]
  );
  const writes = useMemo(
    () => ({
      createProgram: (body) =>
        write('program:new', () => postJSON(`${BASE}/programs`, body), {
          refresh: programs.refresh,
          success: 'Program added',
          failure: 'Could not add the program',
        }),
      patchProgram: (id, body) =>
        write(id, () => sendJSON(`${BASE}/programs/${encodeURIComponent(id)}`, 'PATCH', body), {
          refresh: programs.refresh,
          success: 'Program saved',
          failure: 'Could not save the program',
        }),
      deleteProgram: (id) =>
        write(id, () => sendJSON(`${BASE}/programs/${encodeURIComponent(id)}`, 'DELETE'), {
          refresh: programs.refresh,
          success: 'Program deleted',
          failure: 'Could not delete the program',
        }),
      createApplication: (body) =>
        write('application:new', () => postJSON(`${BASE}/applications`, body), {
          refresh: refreshStates,
          success: 'Application started',
          failure: 'Could not start the application',
          // A program has one application. Another tab may have started it
          // since this page read the list, so the answer is the one there is.
          recover: (err) => {
            if (err?.code !== 'APPLICATION_EXISTS' || !err.applicationId) return null;
            toast?.({
              title: 'This program already has its application',
              description: 'It is open now. A program has one, and it carries on through renewals.',
            });
            return { id: err.applicationId };
          },
        }),
      /**
       * Are these applications stored just as this page holds them? Asked
       * before a merge deletes some. When not, or when it cannot be known, the
       * list is read again and the answer is false.
       */
      applicationsUnchanged: async (held) => {
        try {
          const stored = new Map((await loadApplications()).map((a) => [a.id, JSON.stringify(a)]));
          if (held.every((a) => stored.get(a.id) === JSON.stringify(a))) return true;
        } catch {
          // Not known: treated as changed.
        }
        await refreshApplications();
        return false;
      },
      patchApplication: (id, body, { quiet = false, etag = null, changedWords } = {}) =>
        saveApplication(write, id, body, {
          etag,
          changedWords,
          refresh: refreshStates,
          success: quiet ? null : 'Application saved',
          failure: 'Could not save the application',
        }),
      deleteApplication: (id) =>
        write(id, () => sendJSON(`${BASE}/applications/${encodeURIComponent(id)}`, 'DELETE'), {
          refresh: refreshStates,
          success: 'Application deleted',
          failure: 'Could not delete the application',
        }),
      createEvidence: (body) =>
        write('evidence:new', () => postJSON(`${BASE}/evidence`, body), {
          refresh: refreshEvidenceAndStates,
          success: 'Evidence added',
          failure: 'Could not add the evidence',
        }),
      patchEvidence: (id, body) =>
        write(id, () => sendJSON(`${BASE}/evidence/${encodeURIComponent(id)}`, 'PATCH', body), {
          refresh: refreshEvidenceAndStates,
          success: 'Evidence saved',
          failure: 'Could not save the evidence',
        }),
      deleteEvidence: (id) =>
        write(id, () => sendJSON(`${BASE}/evidence/${encodeURIComponent(id)}`, 'DELETE'), {
          refresh: refreshEvidenceAndStates,
          success: 'Evidence deleted',
          failure: 'Could not delete the evidence',
        }),
      importEvidence: (sourceModule, ids, programIds = []) =>
        importRecords(
          write,
          { sourceModule, ids, programIds },
          {
            refresh: refreshEvidenceAndStates,
            failure: 'Import failed',
            pick: (body) => body,
          }
        ),
      /**
       * The two steps of "Attach from Pages" (attachRecords.js). They are the
       * import and the application save above, sent to the same routes, with
       * two differences that belong to that dialog: the words of a refusal,
       * and, for the first, the evidence rows its own re-read fetched
       * (`evidence`, or null when that re-read did not land; useOwnRead.js).
       */
      recordForAttach: (sourceModule, ids, programIds = []) =>
        importRecords(
          write,
          { sourceModule, ids, programIds },
          {
            refresh: () => ownEvidenceRows(evidence.refresh),
            failure: ATTACH_WORDS.notRecorded,
            pick: (body, rows) => ({ ...body, evidence: rows }),
          }
        ),
      attachEvidence: (id, evidenceIds, etag = null) =>
        saveApplication(
          write,
          id,
          { evidenceIds },
          {
            etag,
            refresh: refreshStates,
            failure: ATTACH_WORDS.notAttached,
            explain: (err) => attachAgainWords(err?.message),
          }
        ),
      /** The rows of a pasted file through one of the API's CSV readers; resolves to `{ created, existing, skipped }`. */
      importEvidenceCsv: (reader, text, programIds = []) =>
        write(
          `import:${reader}`,
          () => postJSON(`${BASE}/evidence/import`, { reader, text, programIds }),
          {
            refresh: refreshEvidenceAndStates,
            failure: 'Import failed',
            pick: (body) => body,
          }
        ),
    }),
    [
      write,
      toast,
      programs.refresh,
      refreshStates,
      refreshEvidenceAndStates,
      refreshApplications,
      evidence.refresh,
      ownEvidenceRows,
    ]
  );

  const refreshAll = useCallback(
    () => Promise.all([refreshPrograms(), refreshApplications(), refreshEvidence()]),
    [refreshPrograms, refreshApplications, refreshEvidence]
  );

  return { programs, applications, evidence, notProvisioned, busyIds, isBusy, writes, refreshAll };
}

/** The server's readiness for one program, optionally bounded to a period. */
export async function loadReadiness(programId, period) {
  const query = period ? `?period=${encodeURIComponent(period)}` : '';
  return (await getJSON(`${BASE}/readiness/${encodeURIComponent(programId)}${query}`)).readiness;
}
