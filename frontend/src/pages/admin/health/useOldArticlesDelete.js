/**
 * The ticks on the Old article store card, and the delete they lead to.
 *
 * Only a complete check offers ticks, and only for a record that came with
 * its id and version: a server from before the delete route sends neither.
 * The server deletes a record only while it is still that version.
 */
import { useMemo, useRef, useState } from 'react';
import { postJSON } from '@/lib/api';
import { refusalSentence } from './SentAlertsCard';

export const OLD_ARTICLES_DELETE_ROUTE = 'cms/old-articles/delete';
/** Records in one request: the server takes no more (cms/old-articles/delete.js DELETE_AT_ONCE). */
export const DELETE_AT_ONCE = 25;

export const canTick = (answer, record) =>
  answer?.complete === true && Boolean(record.id && record.version);

const count = (number) => `${number} ${number === 1 ? 'record' : 'records'}`;

/** What happened, as one or more sentences. */
export function deleteSentence({ deleted, changed, failed, left, stopped }) {
  return [
    `Deleted ${count(deleted)}.`,
    changed &&
      `${count(changed)} changed since the check and ${changed === 1 ? 'was' : 'were'} left alone. Check the old store again to see ${changed === 1 ? 'it' : 'them'} as now.`,
    failed && `${count(failed)} could not be deleted. Press Delete again to retry.`,
    stopped &&
      `It stopped there: ${stopped} ${count(left)} may still be there. Press Delete again to go on.`,
  ]
    .filter(Boolean)
    .join(' ');
}

/** The answer without the records that are gone. Totals that need a new check are left out (`trimmed`). */
export function answerWithout(answer, gone) {
  if (!answer || !gone.size) return answer;
  const groups = answer.groups.map((group) => {
    const records = (group.records || []).filter((record) => !gone.has(record.id));
    return { ...group, records, count: records.length };
  });
  const total = groups.reduce((sum, group) => sum + group.count, 0);
  return { ...answer, groups, total, read: total, trimmed: true };
}

/** The server's answer, or an error for one that does not say what happened to each record. */
function checkedAnswer(done) {
  if ([done?.deleted, done?.changed, done?.failed].every(Array.isArray)) return done;
  throw new Error('The answer was incomplete.');
}

const NOTHING = Object.freeze({ ticked: new Set(), gone: new Set(), busy: false, message: '' });

/** @param {object|null} checked the last answer of the check; a new one clears the ticks */
export function useOldArticlesDelete(checked) {
  const [state, setState] = useState({ ...NOTHING, of: checked });
  const running = useRef(false);
  const now = state.of === checked ? state : { ...NOTHING, of: checked };
  const answer = useMemo(() => answerWithout(checked, now.gone), [checked, now.gone]);
  const chosen = (answer?.groups || [])
    .flatMap((group) => group.records || [])
    .filter((record) => now.ticked.has(record.id) && canTick(answer, record));

  /** Tick or untick some records. */
  const tick = (records, on) => {
    const ticked = new Set(now.ticked);
    for (const { id } of records) {
      if (on) ticked.add(id);
      else ticked.delete(id);
    }
    setState({ ...now, ticked });
  };

  const run = async () => {
    // A second press while the question closes must not start a second run.
    if (running.current) return;
    running.current = true;
    const gone = new Set(now.gone);
    const ticked = new Set(now.ticked);
    const sum = { deleted: 0, changed: 0, failed: 0, left: 0, stopped: '' };
    const show = (more) =>
      setState({ of: checked, gone: new Set(gone), ticked: new Set(ticked), ...more });
    for (let at = 0; at < chosen.length; at += DELETE_AT_ONCE) {
      show({
        busy: true,
        message: `Deleting: ${at} of ${chosen.length} done. Stay on this page until it finishes.`,
      });
      const records = chosen
        .slice(at, at + DELETE_AT_ONCE)
        .map(({ id, version }) => ({ id, version }));
      try {
        const done = checkedAnswer(await postJSON(OLD_ARTICLES_DELETE_ROUTE, { records }));
        for (const id of done.deleted) gone.add(id);
        for (const id of [...done.deleted, ...done.changed]) ticked.delete(id);
        sum.deleted += done.deleted.length;
        sum.changed += done.changed.length;
        sum.failed += done.failed.length;
      } catch (error) {
        sum.stopped = refusalSentence(error);
        sum.left = chosen.length - at;
        break;
      }
    }
    running.current = false;
    show({ busy: false, message: deleteSentence(sum) });
  };

  return { answer, chosen, ticked: now.ticked, busy: now.busy, message: now.message, tick, run };
}
