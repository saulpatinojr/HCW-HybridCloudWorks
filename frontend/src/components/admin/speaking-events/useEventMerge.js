/**
 * What the page does with the owner's answer about two entries for one event
 * (eventDuplicates.js finds them): merge them, keep the owner's and drop the
 * directory's, or remember that they are different events.
 *
 * NOTHING IS LOST HALFWAY. A merge saves the kept entry first and deletes the
 * other only after that save landed. Two of the owner's own entries are read
 * again just before, and the merge is refused if the one about to be deleted
 * has changed since the page read it. Each save names the version the page
 * read, so a change made in another tab is never written over.
 *
 * TWO DIRECTORY EVENTS have no stored entry to remember an answer on, so
 * "they are different" is kept in this browser for those alone.
 *
 * A server from before the merge fields were added refuses the save with
 * nothing stored; the message then says what it is waiting for.
 */
import { useRef, useState } from 'react';
import { getJSON, postJSON } from '@/lib/api';
import { DIRECTORY, TALK } from './eventDuplicates';
import { mergeSave, mergedRef, missingStatus } from './eventMerge';
import { autoEventNotice, makeEventForTalk } from './talkEvents';

export const KEPT_APART_STORAGE = 'hcw-speaking-kept-apart';
export const SERVER_NOT_READY =
  'The server has not been updated for merging yet, so nothing was saved. It works once the server deploy has run.';
export const PAIR_CHANGED =
  'One of these entries was changed or deleted somewhere else, so nothing was saved. The page has read them again; answer once more.';

/** The server's refusal of a field it does not know (functions speaker-event-rules.js). */
const isOldServer = (err) =>
  err?.status === 400 && /names a field a talk does not have/.test(err?.message ?? '');

function reasonFor(err) {
  if (err?.savedOnly) return err.message;
  if (isOldServer(err)) return SERVER_NOT_READY;
  if (err?.status === 412 || err?.code === 'PAIR_CHANGED') return PAIR_CHANGED;
  return `Nothing was saved: ${err?.message || 'the request failed'}`;
}

/** The pairs of directory events this browser was told are different; none when it cannot say. */
function readKeptApart() {
  try {
    const kept = JSON.parse(localStorage.getItem(KEPT_APART_STORAGE));
    return new Set(Array.isArray(kept) ? kept : []);
  } catch {
    return new Set();
  }
}

function rememberKeptApart(kept) {
  try {
    localStorage.setItem(KEPT_APART_STORAGE, JSON.stringify([...kept]));
  } catch {
    // Storage is off: the answer holds until the page is reloaded.
  }
}

const saveTalk = (docId, etag, data) =>
  postJSON('upsertSpeakerEvent', {
    docId,
    data,
    merge: true,
    ...(etag ? { ifMatch: etag } : { createOnly: true }),
  });

/** Refuse when the entry about to be deleted is not the one the page showed. */
async function checkUnchanged(stored) {
  const answer = await getJSON('cms/speakerevents');
  const now = (answer?.items ?? []).find((item) => item.id === stored._docId);
  if (!now || now._etag !== stored._etag) {
    throw Object.assign(new Error(PAIR_CHANGED), { code: 'PAIR_CHANGED' });
  }
}

const listOf = (value) => (Array.isArray(value) ? value : []);

/** Delete the entry that was merged into the other. Already gone is what was asked for. */
async function deleteMerged({ id, title }) {
  try {
    await postJSON('deleteSpeakerEvent', { docId: id });
  } catch (err) {
    if (err?.status === 404) return;
    const why = err?.message || 'the request failed';
    throw Object.assign(
      new Error(
        `The merged entry was saved, but the other entry, “${title}”, could not be deleted: ${why}. Delete it from the list.`
      ),
      { savedOnly: true }
    );
  }
}

/** Save a merge, then delete the second entry when it was the owner's too. Answers the notice to show. */
async function saveMerge(pair, rows, picks, isOwner) {
  const { a, b } = pair;
  const deletesOther = b.source === TALK;
  if (deletesOther) await checkUnchanged(b.stored);
  const save = mergeSave(pair, rows, picks);
  await saveTalk(save.docId, save.etag, save.data);
  if (deletesOther) await deleteMerged(b);
  if (a.source === DIRECTORY && isOwner) {
    // A new talk of the owner's gets its event on the Events page, as one added by hand does.
    return makeEventForTalk(save.docId).then(
      (made) => autoEventNotice(made, null),
      (err) => autoEventNotice(null, err)
    );
  }
  return `Merged into your entry “${save.data.eventName || a.title}”.`;
}

/** Remember the directory's event on the owner's entry, which stops it being listed. */
async function saveHidden({ a, b }) {
  await saveTalk(a.id, a.stored._etag, {
    ...missingStatus(a.stored),
    mergedFrom: [...listOf(a.stored.mergedFrom), mergedRef(b)],
  });
  return `The Community Days copy of “${b.title}” is no longer listed.`;
}

/** Remember on the owner's entry that another one is a different event. */
async function saveDifferent(a, b) {
  await saveTalk(a.id, a.stored._etag, {
    notDuplicateOf: [...listOf(a.stored.notDuplicateOf), b.key],
  });
}

export default function useEventMerge(stored, { isOwner = false } = {}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [keptApart, setKeptApart] = useState(readKeptApart);
  const busyRef = useRef(false);

  /** Run one answer at a time; true when it landed. The entries are read again either way. */
  const run = async (work) => {
    if (busyRef.current) return false;
    busyRef.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    let landed = false;
    try {
      setNotice((await work()) ?? '');
      landed = true;
    } catch (err) {
      setError(reasonFor(err));
      // The merge itself is saved: it must not be sent a second time.
      landed = err?.savedOnly === true;
    }
    await stored.refresh();
    busyRef.current = false;
    setBusy(false);
    return landed;
  };

  const merge = (pair, rows, picks) => run(() => saveMerge(pair, rows, picks, isOwner));

  /** Keep the owner's entry and stop listing the directory's copy of it. */
  const hideDirectory = (pair) => run(() => saveHidden(pair));

  const keepBoth = async ({ key, a, b }) => {
    if (a.source === TALK) {
      return run(() => saveDifferent(a, b));
    }
    const next = new Set(keptApart).add(key);
    rememberKeptApart(next);
    setKeptApart(next);
    return true;
  };

  return {
    merge,
    hideDirectory,
    keepBoth,
    keptApart,
    busy,
    error,
    clearError: () => setError(''),
    notice,
    clearNotice: () => setNotice(''),
  };
}
