/**
 * bee/waiting.js — what the Bee view of the Second Brain shows (ADR 0058):
 * how the last run went, what waits for the owner, and one conversation in
 * full. Conversations are read live from Bee, and nothing of theirs is stored
 * here. `ctx` is what review.js describes.
 */
import { RECORDS, text } from '../brain/model.js';
import { BeeError } from './client.js';
import { fromBee, idOf } from './from-bee.js';
import { heldBy } from './hold-words.js';
import { STATE_ID, holdWordsOf, mark } from './marks.js';
import { TALK, VOICE, markIdOf, titleOf } from './notes.js';

/** Held voice notes shown at once; the rest come up as these are decided. */
export const HELD_SHOWN = 10;
/** Pages of conversations read to find one that is still undecided. */
const MAX_PAGES = 5;

const queryOf = (request) => request.query || new URL(request.url).searchParams;

/** The view's first read: is it connected, is it switched on, and how the last run went. */
export async function overview({ repo, client, timerOn }) {
  const [state, holdWords, on] = await Promise.all([repo.read(STATE_ID), holdWordsOf(repo), timerOn()]);
  return {
    connected: Boolean(client),
    timerOn: on,
    holdWords,
    lastRunAt: state?.lastRunAt ?? null,
    lastSuccessAt: state?.lastSuccessAt ?? null,
    lastError: state?.lastError ?? null,
    lastCounts: state?.lastCounts ?? null,
    pending: state?.pending?.length ?? 0,
  };
}

const minutesOf = ({ startedAt, endedAt }) =>
  startedAt && endedAt ? Math.max(1, Math.round((Date.parse(endedAt) - Date.parse(startedAt)) / 60000)) : null;

/** One finished conversation, as the waiting list shows it. */
const waitingRow = (conversation, holdWords) => ({
  id: conversation.id,
  startedAt: conversation.startedAt,
  minutes: minutesOf(conversation),
  summary: text(conversation.shortSummary || conversation.summary, 500),
  holdWords: heldBy(holdWords, conversation.summary, conversation.shortSummary),
});

/** The conversations still undecided, live from Bee, and the voice notes a hold word stopped. */
export async function waiting(ctx, request) {
  const { repo } = ctx;
  const holdWords = await holdWordsOf(repo);
  const asked = text(queryOf(request).get('cursor'), 2000) || null;
  return fromBee(ctx, async (client) => {
    const rows = [];
    let cursor = asked;
    for (let page = 0; page < MAX_PAGES && !rows.length; page++) {
      const answer = await client.conversations(cursor);
      const finished = answer.items.filter((one) => one.endedAt);
      const marks = await Promise.all(finished.map((one) => repo.read(markIdOf(TALK, one.id))));
      rows.push(...finished.filter((_one, i) => !marks[i]).map((one) => waitingRow(one, holdWords)));
      cursor = answer.cursor;
      if (!cursor) break;
    }
    // Held voice notes come with the first page only.
    return { conversations: rows, cursor, ...(asked ? {} : await heldNotes(ctx, client, holdWords)) };
  });
}

async function heldNotes({ repo }, client, holdWords) {
  const marks = await repo.store.queryDocs(
    RECORDS,
    `SELECT TOP ${HELD_SHOWN + 1} * FROM c WHERE c.ownerId = @owner AND c.type = "bee-mark" AND c.decision = @decision ORDER BY c.id`,
    [
      { name: '@owner', value: repo.ownerId },
      { name: '@decision', value: 'held' },
    ],
    { partitionKey: repo.ownerId },
  );
  const shown = await Promise.all(marks.slice(0, HELD_SHOWN).map((one) => heldNote(repo, client, one, holdWords)));
  return { heldNotes: shown.filter(Boolean), moreHeld: marks.length > HELD_SHOWN };
}

/**
 * A held voice note, read again from Bee. One Bee no longer has leaves the
 * list; one that could not be read right now shows without its text, so it
 * does not take the rest of the list with it.
 */
async function heldNote(repo, client, old, holdWords) {
  const { sourceId } = old;
  try {
    const note = await client.voiceNote(sourceId);
    return { id: note.id, recordedAt: note.recordedAt, text: note.text, holdWords: heldBy(holdWords, note.text) };
  } catch (error) {
    if (error.code === 'BEE_HTTP_404') {
      await mark(repo, VOICE, sourceId, 'gone', { old });
      return null;
    }
    if (error instanceof BeeError) return { id: sourceId, recordedAt: null, text: '', unreadable: true, holdWords: [] };
    throw error;
  }
}

/** One conversation in full, live from Bee, for the owner to read before deciding. */
export async function conversation(ctx, request) {
  const id = idOf(request);
  const holdWords = await holdWordsOf(ctx.repo);
  const found = await fromBee(ctx, (client) => client.conversation(id));
  const { transcript, summary, shortSummary } = found;
  return {
    id,
    startedAt: found.startedAt,
    minutes: minutesOf(found),
    title: titleOf(shortSummary || summary, 'Bee conversation'),
    summary,
    transcript,
    holdWords: heldBy(holdWords, summary, shortSummary, ...transcript.map((line) => line.text)),
  };
}
