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
 * owner opens the Bee view (review.js).
 */
import { BrainError, RECORDS, digest } from '../brain/model.js';
import { isLostWriteRace } from '../cosmos-precondition.js';
import { authoredMessage } from '../http/error-response.js';
import { BeeError } from './client.js';
import { heldBy } from './hold-words.js';
import { VOICE, markIdOf, noteIdOf, textHash, voiceNoteRecord } from './notes.js';

export const STATE_ID = 'bee-state';
export const SETTINGS_ID = 'bee-settings';
/** A run that died is taken over after this long. */
export const LEASE_MS = 5 * 60 * 1000;
/** Pages of 50 read when the list of changes cannot be used. */
export const MAX_LIST_PAGES = 4;
/** The most ids kept waiting between runs. */
export const MAX_PENDING = 1000;
/** A voice note Bee has not finished writing down after this long is given up. */
export const UNREADY_MS = 48 * 60 * 60 * 1000;

export const holdWordsOf = async (repo) => (await repo.read(SETTINGS_ID))?.holdWords ?? [];

/**
 * Remember what was decided about a Bee item: its id, never its words. The
 * mark is written over `old`, the one the decision was made from, and answers
 * false when another decision got there first.
 */
export async function mark(repo, kind, sourceId, decision, { old = null, ...fields } = {}) {
  const next = {
    id: markIdOf(kind, sourceId),
    ownerId: repo.ownerId,
    type: 'bee-mark',
    kind,
    sourceId,
    decision,
    at: new Date().toISOString(),
    ...fields,
  };
  try {
    if (old) await repo.store.replaceDocIfMatch(RECORDS, { ...next, _etag: old._etag }, { partitionKey: repo.ownerId });
    else await repo.store.createDoc(RECORDS, next);
    return true;
  } catch (error) {
    if (isLostWriteRace(error)) return false;
    throw error;
  }
}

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

/**
 * Save a voice note as an Inbox note, or update the one it made before.
 * Answers 'saved', 'updated' or 'unchanged'. `allowed` is set when the owner
 * pressed Keep on a held one, so a later edit in Bee is not held again.
 */
export async function saveVoiceNote({ repo, sources }, note, { allowed = false } = {}) {
  const noteId = noteIdOf(VOICE, note.id);
  const [current, old] = await Promise.all([repo.read(noteId), repo.read(markIdOf(VOICE, note.id))]);
  // Decided by the owner while Bee was being asked.
  if (OWNER_DECIDED.includes(old?.decision)) return 'unchanged';
  const hash = textHash(note.text);
  // Without a mark, version 1 is this collector's own save, cut off before the mark was written.
  const ownVersion = old?.savedVersion ?? 1;
  const touched = current && current.version !== ownVersion;
  if (current && (touched || textHash(current.body) === hash)) {
    if (!old || old.decision !== 'saved')
      await mark(repo, VOICE, note.id, 'saved', { old, noteId, savedVersion: touched ? 0 : current.version, allowed });
    return 'unchanged';
  }
  // Same text over the same version gives the same mutation, so a repeat saves once.
  const saved = await repo.commit(voiceNoteRecord(note), {
    version: current?.version ?? 0,
    mutationId: `bee_${digest(`${noteId}/${current?.version ?? 0}/${hash}`).slice(0, 48)}`,
  });
  try {
    await sources.indexItem(saved);
  } catch {
    // The daily rebuild of the search index repairs it.
  }
  const marked = await mark(repo, VOICE, note.id, 'saved', {
    old,
    noteId,
    savedVersion: saved.version,
    allowed: allowed || old?.allowed === true,
  });
  if (!marked) await yieldToOwner(repo, note.id, noteId);
  return current ? 'updated' : 'saved';
}

const OWNER_DECIDED = ['dismissed', 'erased'];

/**
 * The owner dismissed or deleted this item between the save and its mark: the
 * owner's word stands, so what was just saved is removed again.
 */
async function yieldToOwner(repo, beeId, noteId) {
  const now = await repo.read(markIdOf(VOICE, beeId));
  if (OWNER_DECIDED.includes(now?.decision)) await repo.erase(noteId);
}

/** One waiting id. Answers what happened, or 'waiting' to look again next time. */
async function handle(ctx, id, holdWords) {
  const { repo, client, now } = ctx;
  const old = await repo.read(markIdOf(VOICE, id));
  if (OWNER_DECIDED.includes(old?.decision)) return 'unchanged';
  let note;
  try {
    note = await client.voiceNote(id);
  } catch (error) {
    if (error.code === 'BEE_HTTP_404') return 'gone';
    throw error;
  }
  if (!note.ready) {
    const age = now() - Date.parse(note.recordedAt ?? '');
    return age < UNREADY_MS ? 'waiting' : 'gone';
  }
  if (!note.text) return 'gone';
  if (!old?.allowed && heldBy(holdWords, note.text).length) {
    // An edit in Bee that adds a hold word to a saved note is not copied.
    if (old?.decision === 'saved') return 'unchanged';
    if (old?.decision === 'held') return 'unchanged';
    return (await mark(repo, VOICE, id, 'held', { old })) ? 'held' : 'waiting';
  }
  return saveVoiceNote(ctx, note);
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

const REFUSED = ['BEE_HTTP_401', 'BEE_HTTP_403'];

/**
 * Tell the owner once, on Telegram, that Bee stopped accepting the token:
 * nothing else would show it until the Bee view is opened. Answers whether
 * the owner has been told of a refusal that still stands.
 */
async function tellOfRefusal(notify, state, failure) {
  if (!REFUSED.includes(failure?.code)) return failure ? state.refusalTold === true : false;
  if (state.refusalTold || !notify) return state.refusalTold === true;
  try {
    const result = await notify({
      title: 'Bee stopped accepting the site’s token',
      severity: 'warning',
      source: 'bee-token',
      message: `New voice notes are not coming in. Make a new token with Bee’s own tool and paste it on Integrations → Keys: ${KEYS_PAGE}. Nothing more is said until Bee answers again.`,
    });
    return result?.sent === true;
  } catch {
    return false; // The next run tries again.
  }
}
export const KEYS_PAGE = 'https://hybridcloudworks.com/admin/integrations?tab=keys';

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
