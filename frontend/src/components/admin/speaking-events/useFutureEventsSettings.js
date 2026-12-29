/**
 * The owner's choices for Events to apply to (owner request 2026-12-23): which
 * view the list opens with, and the rules it follows. One copy, held by the
 * page, so the tab's pull-downs and the Settings tab change the same values.
 *
 * SAVED ON THE SERVER, so a choice is still there after signing out and on
 * another device. This browser keeps a copy as well, and the list opens on
 * it while the server is being asked.
 *
 * NO CHOICE IS LOST. One the server has not stored yet is `unsent`, and the
 * browser's copy names it. It goes with the next save, with "Try again", and
 * the next time the page opens, so a choice made while the live server is
 * older than this page is stored by itself after the deploy. Until then the
 * page says it is not saved.
 *
 * A CHOICE WINS OVER A SLOW READ. What was picked since the page opened is
 * kept apart (`picked`), so an answer that lands later cannot undo it.
 *
 * ONE SAVE AT A TIME. Stepping through the pull-down with the arrow keys is a
 * change per step; the steps made while a save is out go together in the next
 * one, so they cannot land in the wrong order.
 *
 * `read` is the server's answer as any other read of the page. Until it has
 * landed the values may be the starting ones, so nothing that deletes may
 * rest on them (OffListCard.jsx).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import useGuardedLoad from '@/components/admin/shared/useGuardedLoad';
import { readIntegrationSettings, saveIntegrationSettings } from '@/lib/adminSettings';
import { FUTURE_EVENTS_DEFAULTS, knownSettings } from '@/lib/futureEventsSettings';

export const SETTINGS_STORAGE = 'hcw-speaking-future-events';
export const KEPT_IN_BROWSER =
  'Kept in this browser only until the next server deploy. It is then saved by itself when you open this page.';

function readBrowserCopy() {
  try {
    const copy = JSON.parse(localStorage.getItem(SETTINGS_STORAGE));
    return { values: knownSettings(copy), unsent: knownSettings(copy?.unsent) };
  } catch {
    return { values: {}, unsent: {} };
  }
}

function writeBrowserCopy(text) {
  try {
    localStorage.setItem(SETTINGS_STORAGE, text);
  } catch {
    // Storage is off: the server's copy is the only one.
  }
}

const NONE = Object.freeze({});
const loadSettings = async () => knownSettings((await readIntegrationSettings())?.futureEvents);
const describeRead = (err) =>
  `The settings of Events to apply to could not be read: ${err?.message}`;

/** A server from before these settings, or before the newest of them, refuses what it does not know. */
const isOldServer = (err) =>
  err?.status === 400 &&
  /Unknown field|a setting this server does not have/.test(err?.message ?? '');

const whyNotSaved = (err) =>
  isOldServer(err)
    ? KEPT_IN_BROWSER
    : `Your last choice is not saved yet: ${err?.message || 'the server did not answer.'}`;

/** What is still to send once `sent` has been stored: anything picked again meanwhile. */
const stillUnsent = (unsent, sent) =>
  Object.fromEntries(Object.entries(unsent).filter(([key, value]) => sent[key] !== value));

/** The choices not stored yet, and the one save at a time that sends them. */
function useUnsent(initial) {
  const unsentRef = useRef(initial);
  const sending = useRef(false);
  const [unsent, setUnsent] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState('');
  const keep = useCallback((next) => {
    unsentRef.current = next;
    setUnsent(next);
  }, []);

  const send = useCallback(async () => {
    if (sending.current) return;
    sending.current = true;
    setSaving(true);
    let failed = '';
    let tried = null;
    // After a failure it goes on only when something was picked since.
    while (Object.keys(unsentRef.current).length > 0 && unsentRef.current !== tried) {
      tried = unsentRef.current;
      try {
        await saveIntegrationSettings({ futureEvents: tried });
        keep(stillUnsent(unsentRef.current, tried));
        failed = '';
      } catch (err) {
        failed = whyNotSaved(err);
      }
    }
    sending.current = false;
    setSaving(false);
    setProblem(failed);
  }, [keep]);

  const add = useCallback(
    (key, value) => {
      keep({ ...unsentRef.current, [key]: value });
      return send();
    },
    [keep, send]
  );
  return { unsent, saving, problem, send, add };
}

/**
 * @param {boolean} authReady
 * @returns {{ values: object, set: (key: string, value: unknown) => Promise<void>, saving: boolean, problem: string, read: object, retry: () => void }}
 *   `problem` is why the settings on screen may not be the saved ones; `retry` reads and saves again.
 */
export default function useFutureEventsSettings(authReady) {
  const [copy] = useState(readBrowserCopy);
  const [picked, setPicked] = useState(copy.unsent);
  const { unsent, saving, problem, send, add } = useUnsent(copy.unsent);
  const read = useGuardedLoad(loadSettings, {
    enabled: authReady,
    empty: NONE,
    describeError: describeRead,
  });

  // The server answers, so send what it has not stored; nothing is sent when all is.
  useEffect(() => {
    if (read.loaded) send();
  }, [read.loaded, read.data, send]);

  const held = { ...copy.values, ...read.data, ...picked };
  const text = JSON.stringify({ ...held, unsent });
  useEffect(() => writeBrowserCopy(text), [text]);

  const set = useCallback(
    (key, value) => {
      setPicked((all) => ({ ...all, [key]: value }));
      return add(key, value);
    },
    [add]
  );

  return {
    values: { ...FUTURE_EVENTS_DEFAULTS, ...held },
    set,
    saving,
    problem: read.error || problem,
    read,
    retry: read.refresh,
  };
}
