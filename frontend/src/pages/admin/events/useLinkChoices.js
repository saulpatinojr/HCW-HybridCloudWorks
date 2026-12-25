/**
 * What an event can link to (#2228): the talks stored on Speaking and the
 * sessions in the Session Catalog, read once when the Events page opens, so
 * the form can offer them by name and the event can show their names.
 *
 * Both reads are best effort. A list that cannot be read leaves the event
 * readable and editable: a link already stored still shows (by its id), and
 * the form says the list could not be read.
 *
 * `talkRecords` keeps each talk as Speaking's list answered it, by id, so an
 * event can say where it and its talk no longer agree (talkDrift.js). It is
 * null when the list could not be read: then nothing is compared.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { getJSON } from '@/lib/api';

/** A talk on Speaking as a choice: its id and the name the Speaking page shows. */
export const talkChoice = (item) => ({
  id: item.id,
  name: item.eventName || item.name || item.id,
  date: typeof item.date === 'string' ? item.date.slice(0, 10) : '',
});

/** A Session Catalog entry as a choice. */
export const sessionChoice = (item) => ({
  id: item.catalogId || item.id,
  name: item.title || item.id,
});

async function readChoices() {
  const [talks, sessions] = await Promise.allSettled([
    getJSON('cms/speakerevents'),
    getJSON('cms/session-catalog'),
  ]);
  const talkItems = talks.status === 'fulfilled' ? talks.value?.items || [] : null;
  return {
    talks: talkItems ? talkItems.map(talkChoice) : null,
    talkRecords: talkItems ? new Map(talkItems.map((item) => [item.id, item])) : null,
    sessions:
      sessions.status === 'fulfilled' ? (sessions.value?.items || []).map(sessionChoice) : null,
  };
}

/**
 * `{ talks, sessions, talkRecords, reload }`: each list, or null when it
 * could not be read; both lists [] until read. `reload` reads them again
 * (after a talk was changed from this page); the newest read wins.
 */
export function useLinkChoices({ authReady }) {
  const [choices, setChoices] = useState({ talks: [], sessions: [], loaded: false });
  const newest = useRef(0);
  const closed = useRef(false);
  const reload = useCallback(async () => {
    // Nothing is read once the page has closed (a save that ends afterwards still asks).
    if (closed.current) return;
    const mine = (newest.current += 1);
    const read = await readChoices();
    if (mine === newest.current && !closed.current) setChoices({ ...read, loaded: true });
  }, []);
  useEffect(() => {
    if (!authReady) return undefined;
    closed.current = false;
    (async () => {
      await reload();
    })();
    return () => {
      closed.current = true;
    };
  }, [authReady, reload]);
  return { ...choices, reload };
}

/** A talk's stored record as Speaking's list answered it, or null when there is none to read. */
export const talkRecord = (choices, id) => choices?.talkRecords?.get?.(id) || null;

/** A name for a talk id: its name when the list has it, else a plain note. */
export const talkName = (choices, id) =>
  choices?.talks?.find((talk) => talk.id === id)?.name || 'A talk on Speaking';

/** A name for a session id: its title when the list has it, else the id itself. */
export const sessionName = (choices, id) =>
  choices?.sessions?.find((session) => session.id === id)?.name || id;
