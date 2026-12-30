/**
 * What the Setup tab reads that no other tab does: the Telegram bot's way
 * back, the timers' switches (functions/src/lib/setup/handlers.js), and the
 * assistant's sign-ins.
 *
 * The site and its server are put live separately, so this page can be newer
 * than the server. A route the server does not have yet answers 404, and
 * `missing` is true: the tab says what waits, and nothing else on it stops.
 */
import { useCallback, useState } from 'react';
import useGuardedLoad from '@/components/admin/shared/useGuardedLoad';
import { useAuthReady } from '@/hooks/useAuthReady';
import { getJSON, postJSON, sendJSON } from '@/lib/api';

export const TELEGRAM_ROUTE = 'cms/setup/telegram';
export const SWITCHES_ROUTE = 'cms/setup/switches';
export const TOOLS_ROUTE = 'cms/config/mcp-servers';

const NOTHING = Object.freeze({ value: null, missing: false });

/** A read that takes "no such route" for an answer. `pick` finds what is wanted in the reply. */
const tolerant = (route, pick) => async () => {
  try {
    const value = pick(await getJSON(route)) ?? null;
    return { value, missing: value === null };
  } catch (error) {
    if (error?.status === 404) return { value: null, missing: true };
    throw error;
  }
};

const readTelegram = tolerant(TELEGRAM_ROUTE, (answer) => answer?.telegram);
const readSwitches = tolerant(SWITCHES_ROUTE, (answer) => (answer?.switches ? answer : null));
const readTools = tolerant(TOOLS_ROUTE, (answer) => answer?.items);

const says = (words) => (error) => error?.message || words;
const telegramFailed = says('Telegram could not be asked.');
const switchesFailed = says('The switches could not be read.');
const toolsFailed = says('The assistant’s tools could not be read.');

/** One read, with the answer to the last step standing in front of it. */
function useLatest(load, describeError) {
  const { authReady } = useAuthReady();
  const { data, refresh, ...read } = useGuardedLoad(load, {
    enabled: authReady,
    empty: NOTHING,
    describeError,
  });
  const [latest, setLatest] = useState(null);
  const again = useCallback(() => {
    setLatest(null);
    return refresh();
  }, [refresh]);
  return { ...read, missing: data.missing, value: latest ?? data.value, setLatest, refresh: again };
}

export function useTelegram() {
  const { setLatest, ...read } = useLatest(readTelegram, telegramFailed);
  const step = useCallback(
    async (action) => {
      const { telegram } = await postJSON(`${TELEGRAM_ROUTE}/${action}`, {});
      setLatest(telegram);
      return telegram;
    },
    [setLatest]
  );
  return { ...read, step };
}

export function useSwitches() {
  const { setLatest, ...read } = useLatest(readSwitches, switchesFailed);
  const turn = useCallback(
    async (id, on) => setLatest(await sendJSON(SWITCHES_ROUTE, 'PUT', { id, on })),
    [setLatest]
  );
  return { ...read, turn };
}

/** The assistant's tool servers, as the AI engine page lists them. */
export const useTools = () => useLatest(readTools, toolsFailed);
