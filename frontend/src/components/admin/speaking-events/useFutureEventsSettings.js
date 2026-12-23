/**
 * The owner's choices for Future Events (owner request 2026-12-23): which
 * view the list opens with, and the rules it follows. One copy, held by the
 * page, so the Show pull-down and the Settings tab change the same value.
 *
 * SAVED ON THE SERVER, so a choice is still there after signing out and on
 * another device. This browser keeps a copy as well: the list opens on it
 * while the server is being asked, and it is what holds the choice when the
 * live server is older than this page and cannot store it yet.
 *
 * A CHOICE WINS OVER A SLOW READ. What was picked since the page opened is
 * kept apart (`picked`), so an answer that lands later cannot undo it.
 *
 * ONE SAVE AT A TIME. Stepping through the pull-down with the arrow keys is a
 * change per step; the steps made while a save is out go together in the next
 * one, so they cannot land in the wrong order.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { getIntegrationSettings, saveIntegrationSettings } from '@/lib/adminSettings';
import { FUTURE_EVENTS_DEFAULTS, knownSettings } from '@/lib/futureEventsSettings';

export const SETTINGS_STORAGE = 'hcw-speaking-future-events';
export const KEPT_IN_BROWSER =
  'Kept in this browser only: the server cannot store this choice until the next server deploy.';

function readBrowserCopy() {
  try {
    return knownSettings(JSON.parse(localStorage.getItem(SETTINGS_STORAGE)));
  } catch {
    return {};
  }
}

function writeBrowserCopy(settings) {
  try {
    localStorage.setItem(SETTINGS_STORAGE, JSON.stringify(settings));
  } catch {
    // Storage is off: the server's copy is the only one.
  }
}

/** A server from before this setting refuses the field by name. */
const isOldServer = (err) => err?.status === 400 && /Unknown field/.test(err?.message ?? '');

const whyNotSaved = (err) =>
  isOldServer(err)
    ? KEPT_IN_BROWSER
    : `This choice was not saved: ${err?.message || 'the server did not answer.'} Choose it again to retry.`;

/**
 * @param {boolean} authReady
 * @returns {{ values: object, set: (key: string, value: unknown) => void, saving: boolean, problem: string }}
 */
export default function useFutureEventsSettings(authReady) {
  const [stored, setStored] = useState(readBrowserCopy);
  const [picked, setPicked] = useState({});
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState('');
  const waiting = useRef({});
  const sending = useRef(false);

  useEffect(() => {
    if (!authReady) return undefined;
    let current = true;
    // Never throws: settings that cannot be read are empty, and the browser's copy stands.
    getIntegrationSettings({ force: true }).then((settings) => {
      if (current) setStored((copy) => ({ ...copy, ...knownSettings(settings?.futureEvents) }));
    });
    return () => {
      current = false;
    };
  }, [authReady]);

  const values = { ...FUTURE_EVENTS_DEFAULTS, ...stored, ...picked };
  const copy = JSON.stringify({ ...stored, ...picked });
  useEffect(() => writeBrowserCopy(JSON.parse(copy)), [copy]);

  const set = useCallback(async (key, value) => {
    setPicked((all) => ({ ...all, [key]: value }));
    waiting.current = { ...waiting.current, [key]: value };
    if (sending.current) return;
    sending.current = true;
    setSaving(true);
    let failed = '';
    while (Object.keys(waiting.current).length > 0) {
      const futureEvents = waiting.current;
      waiting.current = {};
      try {
        await saveIntegrationSettings({ futureEvents });
        failed = '';
      } catch (err) {
        failed = whyNotSaved(err);
      }
    }
    sending.current = false;
    setSaving(false);
    setProblem(failed);
  }, []);

  return { values, set, saving, problem };
}
