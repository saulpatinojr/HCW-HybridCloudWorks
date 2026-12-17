/**
 * What an event can link to (#2228): the talks stored on Speaking and the
 * sessions in the Session Catalog, read once when the Events page opens, so
 * the form can offer them by name and the event can show their names.
 *
 * Both reads are best effort. A list that cannot be read leaves the event
 * readable and editable: a link already stored still shows (by its id), and
 * the form says the list could not be read.
 */
import { useEffect, useState } from 'react';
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
  return {
    talks: talks.status === 'fulfilled' ? (talks.value?.items || []).map(talkChoice) : null,
    sessions:
      sessions.status === 'fulfilled' ? (sessions.value?.items || []).map(sessionChoice) : null,
  };
}

/** `{ talks, sessions }`: each a list, or null when it could not be read; both [] until read. */
export function useLinkChoices({ authReady }) {
  const [choices, setChoices] = useState({ talks: [], sessions: [], loaded: false });
  useEffect(() => {
    if (!authReady) return undefined;
    let live = true;
    (async () => {
      const read = await readChoices();
      if (live) setChoices({ ...read, loaded: true });
    })();
    return () => {
      live = false;
    };
  }, [authReady]);
  return choices;
}

/** A name for a talk id: its name when the list has it, else a plain note. */
export const talkName = (choices, id) =>
  choices?.talks?.find((talk) => talk.id === id)?.name || 'A talk on Speaking';

/** A name for a session id: its title when the list has it, else the id itself. */
export const sessionName = (choices, id) =>
  choices?.sessions?.find((session) => session.id === id)?.name || id;
