/**
 * job.js — the `make-article-audio` job: one live article read aloud by the
 * voice the owner chose for articles, kept as a private take to listen to
 * before it goes live (ADR 0056).
 *
 *   1. refuse what cannot or may not be read, before anything is spent: not
 *      live, the wrong kind, too short or long, no voice, over the month's
 *      allowance, or a run already going (a second press would pay twice);
 *   2. claim the run on the article under its version (`ifMatch`), so of two
 *      presses at the same moment only one goes on;
 *   3. read it. The adapter checks the plan's credits for the whole text first;
 *   4. store the file, then the take. The take readers hear does not change:
 *      putting the new one live is the owner's own press;
 *   5. on a failure keep every earlier take and store a sentence.
 */
import { randomBytes } from 'node:crypto';
import { storedFailure } from '../http/error-response.js';
import { JobFailedError } from '../job-model.js';
import { isPreconditionFailed } from '../cosmos-precondition.js';
import { creditsNeeded } from '../listen-and-learn/speech/elevenlabs-credits.js';
import { readAloud } from '../listen-and-learn/speech/elevenlabs-reading.js';
import {
  ARTICLE_AUDIO_CONTAINER,
  allowanceRefusal,
  articleRefusal,
  audioFile,
  audioRecord,
  isMaking,
  spokenText,
  textRefusal,
} from './model.js';
import { readArticleVoice } from './settings.js';
import { creditsUsedThisMonth, recordReading } from './usage.js';

const MAX_ID_CHARS = 200;
export const NO_VOICE = 'Choose the voice for articles first, in Platform Settings, Audio.';
const ALREADY = 'Audio for this article is already being made. Wait for it to finish.';

/** The payload rule: `{ contentId }`. */
export function parseArticleAudioPayload(payload) {
  const contentId = typeof payload?.contentId === 'string' ? payload.contentId.trim() : '';
  if (!contentId || contentId.length > MAX_ID_CHARS) return { error: 'contentId is required.' };
  return { value: { contentId } };
}

/** `20261226093015` and six random digits: sortable, and never the same twice. */
const newTakeId = (now) => `${now.toISOString().replace(/\D/g, '').slice(0, 14)}${randomBytes(3).toString('hex')}`;

const refuse = (sentence) => {
  if (sentence) throw new JobFailedError(sentence);
};

/** Everything checked before the run is claimed. Spends nothing. */
async function whatToRead({ store, now }, contentId, jobId) {
  const doc = await store.readDoc('content', contentId, contentId);
  refuse(articleRefusal(doc));
  const { run } = audioRecord(doc);
  if (isMaking(run, now().getTime()) && run.jobId !== jobId) refuse(ALREADY);
  const spoken = spokenText(doc);
  refuse(textRefusal(spoken));
  const { voiceId, monthlyCredits } = await readArticleVoice(store);
  if (!voiceId) refuse(NO_VOICE);
  const used = await creditsUsedThisMonth(store, now());
  refuse(allowanceRefusal({ used, needed: creditsNeeded(spoken.characters), monthlyCredits }));
  return { doc, spoken, voiceId };
}

/** Mark the run on the article as it was read; a write in between means someone else got there first. */
async function claim(store, doc, run) {
  try {
    await store.patchDoc('content', doc.id, { articleAudio: { ...audioRecord(doc), run } }, { ifMatch: doc._etag });
  } catch (error) {
    if (isPreconditionFailed(error)) {
      refuse('The article was changed at the same moment. Nothing was spent. Press Make audio again.');
    }
    throw error;
  }
}

/** Write to the record as it is now: the owner may have put a take live or removed it meanwhile. */
async function updateRecord({ store }, contentId, change) {
  for (let attempt = 1; ; attempt += 1) {
    const doc = await store.readDoc('content', contentId, contentId);
    if (!doc) return null;
    const next = change(audioRecord(doc));
    try {
      await store.patchDoc('content', contentId, { articleAudio: next }, { ifMatch: doc._etag });
      return next;
    } catch (error) {
      if (!isPreconditionFailed(error) || attempt === 4) throw error;
    }
  }
}

/** Remove a file nobody can reach any more. Best effort: a file left behind has no address. */
async function removeFile({ storage, log }, contentId, take) {
  if (!take) return;
  try {
    await storage.deleteBlob(ARTICLE_AUDIO_CONTAINER, audioFile(contentId, take.id));
  } catch (error) {
    log?.warn?.(`article-audio: an old file was not deleted (${error?.code ?? 'error'})`);
  }
}

async function makeTake(deps, { contentId, spoken, voiceId, signal }) {
  const { model } = await deps.ai.modelForTask({ task: 'articleVoice' });
  const reading = await deps.read({
    text: spoken.text,
    voiceId,
    model,
    signal,
    onBilled: (billed) => recordReading({ store: deps.store, ai: deps.ai }, { model, ...billed }),
  });
  const madeAt = deps.now();
  const take = {
    id: newTakeId(madeAt),
    madeAt: madeAt.toISOString(),
    textHash: spoken.textHash,
    voiceId,
    model: reading.model,
    durationSeconds: reading.estimatedSeconds,
    bytes: reading.bytes,
    characters: reading.characters,
    credits: reading.billedCharacters,
    speechTier: reading.subscription?.tier ?? null,
    speechFreePlan: typeof reading.subscription?.freePlan === 'boolean' ? reading.subscription.freePlan : null,
  };
  await deps.storage.uploadBlob(ARTICLE_AUDIO_CONTAINER, audioFile(contentId, take.id), reading.audio, reading.contentType);
  return take;
}

/**
 * @param {object} payload
 * @param {object} deps
 * @param {{ readDoc: Function, patchDoc: Function, queryDocs: Function, upsertDoc: Function }} deps.store
 * @param {{ uploadBlob: Function, deleteBlob: Function }} deps.storage
 * @param {{ modelForTask: Function, getCostEstimate: Function }} deps.ai
 * @returns {Promise<object>} the job's small result
 */
export async function runArticleAudioJob(
  payload,
  { store, storage, ai, job = {}, now = () => new Date(), read = readAloud, signal = null, log = null }
) {
  const parsed = parseArticleAudioPayload(payload);
  refuse(parsed.error);
  const { contentId } = parsed.value;
  const deps = { store, storage, ai, now, read, log };
  const jobId = job?.id || null;

  const { doc, spoken, voiceId } = await whatToRead(deps, contentId, jobId);
  const startedAt = now().toISOString();
  await claim(store, doc, { status: 'making', jobId, startedAt });

  try {
    const take = await makeTake(deps, { contentId, spoken, voiceId, signal });
    let replaced = null;
    const saved = await updateRecord(deps, contentId, (record) => {
      replaced = record.take && record.take.id !== record.live?.id ? record.take : null;
      return { ...record, run: null, take };
    });
    if (!saved) {
      await removeFile(deps, contentId, take);
      throw new JobFailedError('The article was deleted while its audio was being made, so nothing was kept.');
    }
    await removeFile(deps, contentId, replaced);
    log?.log?.(`${job?.type ?? 'make-article-audio'}: ${take.bytes} bytes, ${take.credits} credits`);
    return { contentId, takeId: take.id, durationSeconds: take.durationSeconds, credits: take.credits };
  } catch (error) {
    const sentence = storedFailure(error, 'The audio could not be made.');
    await updateRecord(deps, contentId, (record) => ({
      ...record,
      run: { status: 'failed', jobId, startedAt, error: sentence },
    })).catch(() => {
      // Refused once the job's own time is up; model.js reads the run as failed after 20 minutes.
    });
    throw error;
  }
}
