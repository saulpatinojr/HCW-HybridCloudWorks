/**
 * An agent key tab's read and writes (ADR 0037), over the shared race-safe
 * loader: one `cms/agent-content/key` read for that key, re-read after every
 * write so the card shows what the API holds, never what the browser assumed.
 * `agent` is the key's id; Koda's calls carry none, as they always have.
 *
 * The generated secret is NOT part of the loaded data: the writes return the
 * API's answer to the caller, and the tab keeps the secret in its own state
 * for the one reveal.
 *
 * Each write resolves `{ answer, refreshed }`: the API's answer, and whether
 * the re-read after it landed. A failed re-read is NOT thrown: the write
 * happened, and for Generate the answer carries the only copy of the key, so
 * the tab shows it and says the card could not be re-read, rather than
 * telling the owner nothing changed and losing the key.
 */
import { useCallback, useMemo } from 'react';
import useGuardedLoad from '@/components/admin/shared/useGuardedLoad';
import { useAuthReady } from '@/hooks/useAuthReady';
import {
  generateKodaKey,
  readKodaKey,
  revokeKodaKey,
  setKodaCapabilities,
} from '@/lib/agentContent';

export const EMPTY = Object.freeze({
  key: { present: false, active: false, capabilities: {} },
  capabilities: [],
  limits: { requestsPerMinute: 120 },
  basePath: '/api/agent-content/v1',
  endpoints: [],
});

const describeError = (error) => error?.message || 'The agent key could not be read.';

/**
 * Read the key's state, and treat an answer with no key record in it as a
 * read that failed (#2053). The server always sends a key record, also when
 * there is no key (`present: false`). So an answer without one (nothing at
 * all, or an empty `{}`) means the key's state is not known. Showing that as
 * "No key yet" would offer Generate key, which replaces a live key without
 * asking; a failed read shows "could not be read" and Try again instead. An
 * empty answer used to crash the tab.
 */
/**
 * Does the answer say, in so many words, whether a key exists and whether it
 * is active? Both are always sent as true or false. A record without them (an
 * empty one, a list) would read as "no key", which is the mistake to avoid.
 */
const saysKeyState = (key) => typeof key?.present === 'boolean' && typeof key?.active === 'boolean';

async function readKeyState(named) {
  const answer = await readKodaKey(...named);
  if (!saysKeyState(answer?.key)) {
    throw new Error('The answer did not include the key’s state.');
  }
  return answer;
}

export default function useKodaKey(agent = 'koda') {
  const { authReady } = useAuthReady();
  // Koda's calls name no agent, so the route and the arguments are as before.
  const named = useMemo(() => (agent === 'koda' ? [] : [agent]), [agent]);
  const load = useCallback(() => readKeyState(named), [named]);
  const { data, loaded, error, refresh } = useGuardedLoad(load, {
    enabled: authReady,
    empty: EMPTY,
    describeError,
  });

  const generate = useCallback(async () => {
    const answer = await generateKodaKey(...named);
    const refreshed = await refresh();
    return { answer, refreshed };
  }, [refresh, named]);

  const setCapability = useCallback(
    async (id, on) => {
      const answer = await setKodaCapabilities({ [id]: on }, ...named);
      const refreshed = await refresh();
      return { answer, refreshed };
    },
    [refresh, named]
  );

  const revoke = useCallback(async () => {
    const answer = await revokeKodaKey(...named);
    const refreshed = await refresh();
    return { answer, refreshed };
  }, [refresh, named]);

  return { data: data || EMPTY, loaded, error, refresh, generate, setCapability, revoke };
}
