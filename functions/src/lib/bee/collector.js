/**
 * bee/collector.js — brings new voice notes from Bee into the Second Brain
 * Inbox (ADR 0058). The timer runs it every 30 minutes, and Collect now on
 * the Bee view runs it by hand.
 *
 * Each run asks Bee which voice notes changed since the last run, adds them
 * to the waiting ids, and works through those ids: one read each, then one
 * of five ends.
 *
 *   not ready yet      Bee is still writing it down: looked at again next time
 *   a hold word in it  not saved; its id joins the waiting list (HELD)
 *   new                saved as an Inbox note
 *   changed in Bee     the note is updated, unless the owner has touched it
 *   decided before     left alone (kept, dismissed or erased by the owner)
 *
 * Bee forgets its list of changes after 7 days. When the saved place is
 * refused, and on the first run, the newest voice notes are listed instead;
 * the ids that were already decided are skipped, so nothing comes in twice.
 *
 * Conversations are never touched here: they are read live, only when the
 * owner opens the Bee view (waiting.js).
 */
import { BrainError, RECORDS } from '../brain/model.js';
import { isLostWriteRace } from '../cosmos-precondition.js';
import { authoredMessage } from '../http/error-response.js';
import { BeeError } from './client.js';
import { heldBy } from './hold-words.js';
import { STATE_ID, holdWordsOf, mark, ownerDecided } from './marks.js';
import { VOICE, markIdOf } from './notes.js';
import { tellOfRefusal } from './refusal.js';
import { saveVoiceNote } from './save-note.js';

/** A run that died is taken over after this long. */
export const LEASE_MS = 5 * 60 * 1000;
/** Pages of 50 read when the list of changes cannot be used. */
export const MAX_LIST_PAGES = 4;
/** The most ids kept waiting between runs. */
export const MAX_PENDING = 1000;
/** A voice note Bee has not finished writing down after this long is given up. */
export const UNREADY_MS = 48 * 60 * 60 * 1000;

/** Take the run, or answer null when another one has it. */
async function claim({ repo, now }) {
  const state = await repo.read(STATE_ID);
  if (state?.runningUntil > now()) return null;
  const next = {
    ...(state ?? { id: STATE_ID, ownerId: repo.ownerId, type: STATE_ID, cursor: null, pending: [] }),
    runningUntil: now() + LEASE_MS,
    lastRunAt: new Date(now()).toISOString(),
  };
  try {
    return state
      ? await repo.store.replaceDocIfMatch(RECORDS, next, { partitionKey: repo.ownerId })
      : await repo.store.createDoc(RECORDS, next);
  } catch (error) {
    if (isLostWriteRace(error)) return null;
    throw error;
  }
}

/** What Bee says changed, as ids to look at, and the place to carry on from. */
async function whatChanged(client, cursor) {
  if (cursor) {
    try {
      return await client.changes(cursor);
    } catch (error) {
      if (!(error instanceof BeeError) || error.code !== 'BEE_CURSOR') throw error;
    }
  }
  // The place comes first, so a note made while the list is read is not missed.
  const start = await client.changes();
  const ids = [];
  let page = null;
  for (let read = 0; read < MAX_LIST_PAGES; read++) {
    const answer = await client.voiceNotes(page);
    ids.push(...answer.items.map((note) => note.id));
    page = answer.cursor;
    if (!page) break;
  }
  return { voiceNoteIds: ids, cursor: start.cursor };
}

/** The voice note, or null when Bee no longer has it. */
async function readVoiceNote(client, id) {
  try {
    return await client.voiceNote(id);
  } catch (error) {
    if (error.code === 'BEE_HTTP_404') return null;
    throw error;
  }
}

/** Why there is nothing to save from it: 'gone', 'waiting' while Bee is still writing it down, or null. */
function nothingToSave(note, now) {
  if (note && !note.ready) return now - Date.parse(note.recordedAt ?? '') < UNREADY_MS ? 'waiting' : 'gone';
  return note?.text ? null : 'gone';
}

/** One waiting id. Answers what happened, or 'waiting' to look again next time. */
async function handle(ctx, id, holdWords) {
  const { repo, client, now } = ctx;
  const old = await repo.read(markIdOf(VOICE, id));
  if (ownerDecided(old)) return 'unchanged';
  const note = await readVoiceNote(client, id);
  const nothing = nothingToSave(note, now());
  if (nothing) return nothing;
  if (old?.allowed || !heldBy(holdWords, note.text).length) return saveVoiceNote(ctx, note);
  // Held already, or an edit in Bee that adds a hold word to a saved note: that edit is not copied.
  if (['saved', 'held'].includes(old?.decision)) return 'unchanged';
  return (await mark(repo, VOICE, id, 'held', { old })) ? 'held' : 'waiting';
}

/**
 * The same, with a trouble that belongs to this one voice note put off to the
 * next run, so it cannot hold up the ones behind it: an answer that could not
 * be read, or a save that met the owner's own.
 */
async function handleOrWait(ctx, id, holdWords) {
  try {
    return await handle(ctx, id, holdWords);
  } catch (error) {
    if (error instanceof BrainError || ['BEE_UNREADABLE', 'BEE_HTTP_400'].includes(error.code)) return 'waiting';
    throw error;
  }
}

/**
 * One run. Answers `{ ran, reason?, counts?, pending? }` and never throws for
 * a failure at Bee: that is kept on the state for the Bee view to say.
 *
 * @param {object} deps
 * @param {object} deps.repo - createBrainRepository
 * @param {object} deps.sources - createSourceService(repo)
 * @param {object} deps.client - createBeeClient
 * @param {() => number} [deps.now]
 * @param {number} [deps.budgetMs] - no new voice note is started after this long
 * @param {Function|null} [deps.notify] - createNotifier's notifyTelegram, for a refused token
 */
export async function collectVoiceNotes({ repo, sources, client, now = Date.now, budgetMs = 120_000, notify = null }) {
  const holdWords = await holdWordsOf(repo);
  if (!holdWords.length) return { ran: false, reason: 'no-hold-words' };
  const state = await claim({ repo, now });
  if (!state) return { ran: false, reason: 'busy' };

  const ctx = { repo, sources, client, now };
  const until = now() + budgetMs;
  const counts = { saved: 0, updated: 0, held: 0 };
  const waiting = [];
  let { cursor } = state;
  let queue = state.pending ?? [];
  let failure = null;
  try {
    const changed = await whatChanged(client, cursor);
    queue = [...new Set([...queue, ...changed.voiceNoteIds])].slice(0, MAX_PENDING);
    cursor = changed.cursor ?? cursor;
    while (queue.length && now() < until) {
      const outcome = await handleOrWait(ctx, queue[0], holdWords);
      const [id] = queue.splice(0, 1);
      if (outcome === 'waiting') waiting.push(id);
      else if (outcome in counts) counts[outcome] += 1;
    }
  } catch (error) {
    failure = error;
    // The one that failed goes last, so it cannot stand in front of the others next time.
    if (queue.length > 1) queue.push(queue.shift());
  }
  const pending = [...queue, ...waiting];
  const at = new Date(now()).toISOString();
  await repo.putInternal({
    id: STATE_ID,
    type: STATE_ID,
    cursor,
    pending,
    runningUntil: 0,
    lastRunAt: state.lastRunAt,
    lastSuccessAt: failure ? (state.lastSuccessAt ?? null) : at,
    lastError: failure instanceof BeeError ? { code: failure.code, message: authoredMessage(failure, 'Bee could not be read.'), at } : null,
    lastCounts: counts,
    refusalTold: await tellOfRefusal(notify, state, failure),
  });
  if (failure && !(failure instanceof BeeError)) throw failure;
  return { ran: !failure, ...(failure && { reason: failure.code }), counts, pending: pending.length };
}
