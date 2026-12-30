/**
 * bee/review.js — what the owner decides on the Bee view of the Second Brain
 * (ADR 0058); what the view shows is in waiting.js. handlers.js wraps each
 * one in the owner check; every function takes `ctx` first:
 * `{ repo, sources, env, client, timerOn }`, where `client` is null until the
 * token is set.
 *
 * Nothing of a conversation is stored until the owner presses Keep.
 * Dismissing one stores its id and no words.
 */
import { write } from '../brain/handler-actions.js';
import { BrainError, MAX_BODY, RECORDS, clean, fail, readJson, text } from '../brain/model.js';
import { isBeeNote } from '../brain/held.js';
import { collectVoiceNotes } from './collector.js';
import { fromBee, idOf } from './from-bee.js';
import { validateHoldWords } from './hold-words.js';
import { SETTINGS_ID, mark } from './marks.js';
import { TALK, VOICE, conversationRecord, markIdOf, markIdOfNote, transcriptMarkdown } from './notes.js';
import { saveVoiceNote } from './save-note.js';
import { overview } from './waiting.js';

/** Collect now stops starting new voice notes after this long, inside the page's own wait. */
const COLLECT_NOW_BUDGET_MS = 25_000;

const ACTIONS = ['keep', 'dismiss', 'restore'];
async function decisionOf(request) {
  const body = await readJson(request);
  if (!ACTIONS.includes(body.action)) fail(400, 'INVALID', 'Choose keep, dismiss or restore.');
  return body;
}

/** A decision that met another one is said, not lost. */
const settle = (written) => {
  if (!written) fail(409, 'BUSY', 'This item changed just now. Look at the list again.');
};

/** Dismiss an undecided item, or take a dismissal back. */
async function setAside({ repo }, kind, id, action, before) {
  const old = await repo.read(markIdOf(kind, id));
  if (action === 'dismiss') {
    if (old && ![before, 'dismissed'].includes(old.decision)) fail(409, 'DECIDED', 'This item was already saved or deleted.');
    if (old?.decision !== 'dismissed') settle(await mark(repo, kind, id, 'dismissed', { old }));
  } else {
    if (old?.decision !== 'dismissed') fail(409, 'DECIDED', 'Only a dismissed item can be brought back.');
    if (before) settle(await mark(repo, kind, id, before, { old }));
    else await repo.store.deleteDoc(RECORDS, markIdOf(kind, id), repo.ownerId);
  }
  return { ok: true };
}

/** Keep, dismiss or bring back a conversation. */
export async function decideConversation(ctx, request) {
  const id = idOf(request);
  const body = await decisionOf(request);
  if (body.action !== 'keep') return setAside(ctx, TALK, id, body.action, null);
  return keepConversation(ctx, id, body);
}

async function keepConversation(ctx, id, body) {
  const { repo } = ctx;
  const old = await repo.read(markIdOf(TALK, id));
  if (old?.decision === 'erased') fail(409, 'DECIDED', 'You deleted this conversation’s note for good, so it is not saved again.');
  const title = text(body.title, 300);
  const summary = typeof body.summary === 'string' ? body.summary.trim() : '';
  if (!title || (!summary && body.includeTranscript !== true))
    fail(400, 'INVALID', 'Give the note a title and some text, or tick the transcript.');
  const found = await fromBee(ctx, (client) => client.conversation(id));
  const transcript = body.includeTranscript === true ? transcriptMarkdown(found.transcript, MAX_BODY - Buffer.byteLength(summary) - 16) : '';
  const record = conversationRecord(found, { title, body: `${summary}${transcript}`.trim() });
  let saved;
  try {
    saved = await write(ctx, { item: record, version: 0, mutationId: body.mutationId });
  } catch (error) {
    // The note is there already: an earlier Keep saved it and lost its answer.
    if (!(error instanceof BrainError) || error.code !== 'CONFLICT') throw error;
    saved = { item: clean(await repo.read(record.id)), already: true };
  }
  if (old?.decision !== 'kept') settle(await mark(repo, TALK, id, 'kept', { old, noteId: record.id }));
  return saved;
}

/** Keep, dismiss or bring back a voice note that a hold word stopped. */
export async function decideVoiceNote(ctx, request) {
  const id = idOf(request);
  const { action } = await decisionOf(request);
  if (action !== 'keep') return setAside(ctx, VOICE, id, action, 'held');
  const old = await ctx.repo.read(markIdOf(VOICE, id));
  if (!['held', 'saved'].includes(old?.decision)) fail(409, 'DECIDED', 'This voice note is not waiting for you.');
  const note = await fromBee(ctx, (client) => client.voiceNote(id));
  if (!note.text) fail(409, 'EMPTY', 'Bee has no text for this voice note yet.');
  await saveVoiceNote(ctx, note, { allowed: true });
  return { ok: true };
}

/** Replace the hold words. Collecting starts only once there is at least one. */
export async function saveHoldWords({ repo }, request) {
  const body = await readJson(request);
  const holdWords = validateHoldWords(body.words);
  await repo.putInternal({ id: SETTINGS_ID, type: SETTINGS_ID, holdWords, updatedAt: new Date().toISOString() });
  return { holdWords };
}

/** Collect now, by hand: the same run as the timer's, with a shorter time. */
export async function collectNow(ctx) {
  const run = await fromBee(ctx, (client) => collectVoiceNotes({ ...ctx, client, budgetMs: COLLECT_NOW_BUDGET_MS }));
  if (run.reason === 'no-hold-words') fail(409, 'NO_HOLD_WORDS', 'Save your hold words first. Nothing is collected until you say what must stay out.');
  if (run.reason === 'busy') fail(409, 'BUSY', 'Voice notes are being collected right now. Look again in a minute.');
  return { ...(await overview(ctx)), ran: run.ran };
}

/**
 * Delete a Bee note for good: the note, its recovery copies, their history
 * and their search entries.
 * The mark is written first, so the collector cannot bring it back while the
 * rest is removed, and it keeps none of the words.
 */
export async function eraseNote({ repo }, request) {
  const noteId = String(request.params.id ?? '');
  if (!isBeeNote(noteId)) fail(400, 'INVALID', 'Only a note that came from Bee can be deleted for good.');
  const [note, old] = await Promise.all([repo.read(noteId), repo.read(markIdOfNote(noteId))]);
  if (!note && !old) fail(404, 'NOT_FOUND', 'Item no longer available.');
  await repo.putInternal({
    id: markIdOfNote(noteId),
    type: 'bee-mark',
    decision: 'erased',
    at: new Date().toISOString(),
  });
  for (const copy of await repo.copiesOf(noteId)) await repo.erase(copy.id);
  await repo.erase(noteId);
  return { ok: true };
}
