/**
 * The Developer API tab's read and writes (ADR 0042), over the shared
 * race-safe loader: one `cms/developer-api/keys` read, re-read after every
 * write so the list shows what the API holds, never what the browser assumed.
 * Follows useKodaKey.js.
 *
 * The plaintext secret from Make or Rotate is NOT part of the loaded data:
 * the write returns the API's answer to the caller, and the tab keeps the
 * secret in its own state for the one reveal.
 *
 * Each write resolves `{ answer, refreshed }`. A failed re-read is not thrown:
 * the write happened, and for Make and Rotate the answer carries the only copy
 * of the key, so the tab still shows it and says the list may be stale.
 */
import { useCallback } from 'react';
import useGuardedLoad from '@/components/admin/shared/useGuardedLoad';
import { useAuthReady } from '@/hooks/useAuthReady';
import {
  createDeveloperKey,
  listDeveloperKeys,
  revokeDeveloperKey,
  rotateDeveloperKey,
  updateDeveloperKey,
} from '@/lib/developerApi';

export const EMPTY = Object.freeze({
  keys: [],
  scopes: [],
  limits: { keyedRequestsPerMinute: 120 },
  basePath: '/api/developer/v1',
  endpoints: [],
  proposalCleanup: null,
});

const describeError = (error) => error?.message || 'The organizer keys could not be read.';

/**
 * Does the answer say which keys exist and what a key may do? The server
 * always sends both as lists, `keys` (empty when no key was made) and
 * `scopes` (the things a key can be allowed to do).
 */
const saysKeyList = (answer) => Array.isArray(answer?.keys) && Array.isArray(answer?.scopes);

/**
 * Read the key list, and treat an answer without one as a read that failed
 * (#2059), as useKodaKey.js does. An answer with no list in it (nothing at
 * all, or an empty `{}`) means the keys are not known. Showing that as "No
 * organizer keys yet" would say something nobody checked, and could lead the
 * owner to make a second key for an organizer who already has one. A failed
 * read shows "could not be read" and Try again instead.
 */
async function readKeyList() {
  const answer = await listDeveloperKeys();
  if (!saysKeyList(answer)) {
    throw new Error('The answer did not include the list of keys.');
  }
  return answer;
}

export default function useDeveloperKeys() {
  const { authReady } = useAuthReady();
  const { data, loaded, error, refresh } = useGuardedLoad(readKeyList, {
    enabled: authReady,
    empty: EMPTY,
    describeError,
  });

  const then = useCallback(
    async (write) => {
      const answer = await write();
      const refreshed = await refresh();
      return { answer, refreshed };
    },
    [refresh]
  );

  const create = useCallback((organizer) => then(() => createDeveloperKey(organizer)), [then]);
  const rotate = useCallback((keyId) => then(() => rotateDeveloperKey(keyId)), [then]);
  const update = useCallback(
    (keyId, change) => then(() => updateDeveloperKey(keyId, change)),
    [then]
  );
  const revoke = useCallback((keyId) => then(() => revokeDeveloperKey(keyId)), [then]);

  // `data` is the empty shape until a read lands, and a read lands only with
  // a key list in it, so there is nothing to fall back to here.
  return { data, loaded, error, refresh, create, rotate, update, revoke };
}
