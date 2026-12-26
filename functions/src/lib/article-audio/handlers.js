/**
 * handlers.js — the admin's side of "Listen to this article" (ADR 0056).
 *
 *   GET    cms/article-audio/{contentId}              where it stands, and what a reading would cost
 *   POST   cms/article-audio/{contentId}/live         put the newest take live        { takeId }
 *   DELETE cms/article-audio/{contentId}              remove the audio, live and not
 *   GET    cms/article-audio/{contentId}/takes/{takeId}   listen to a take, privately
 *
 * Making a take is the `make-article-audio` job (job.js), queued through the
 * generic enqueueJob route. All are publisher: they decide what the public
 * site plays. None is on an agent key's list (agent-content/admin-access.js).
 */
import { randomUUID } from 'node:crypto';
import { recordMutationAudit } from '../audit.js';
import { isPreconditionFailed } from '../cosmos-precondition.js';
import { authoredMessage, errorCode, errorResponse } from '../http/error-response.js';
import { creditsNeeded } from '../listen-and-learn/speech/elevenlabs-credits.js';
import { readSubscription } from '../listen-and-learn/speech/elevenlabs-account.js';
import { readSetting } from '../listen-and-learn/speech/read-setting.js';
import {
  ARTICLE_AUDIO_CONTAINER,
  allowanceRefusal,
  articleRefusal,
  audioFile,
  audioRecord,
  isMaking,
  isTakeId,
  licenceRefusal,
  presentRun,
  presentTake,
  publicAudio,
  spokenText,
  textRefusal,
} from './model.js';
import { NO_VOICE } from './job.js';
import { readArticleVoice } from './settings.js';
import { creditsUsedThisMonth } from './usage.js';

const ROLE = 'publisher';

const json = (status, body) => ({
  status,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' },
  body: JSON.stringify(body),
});
const NOT_FOUND = json(404, { error: 'That article was not found.' });
const CHANGED = json(409, { error: 'The article was changed at the same moment. Try again.', code: 'CONFLICT' });

/** A route: the role, the article, then the work; a lost write race is a 409 and anything else a logged 500. */
function route(deps, sentence, work) {
  return async (request, context) => {
    const auth = await deps.guard.requireRole(request, ROLE);
    if (auth.error) return auth.error;
    const contentId = String(request.params?.contentId || '');
    try {
      const doc = contentId ? await deps.store.readDoc('content', contentId, contentId) : null;
      if (!doc) return NOT_FOUND;
      return await work(deps, { request, context, user: auth.user, contentId, doc });
    } catch (error) {
      if (isPreconditionFailed(error)) return CHANGED;
      return errorResponse(context, sentence, error, 500, request);
    }
  };
}

/** The plan's credits left, or the sentence saying why they are not known. */
async function planCredits({ env, readAccount, fetchImpl }) {
  const key = readSetting(env, 'ELEVENLABS_API_KEY');
  if (!key) return { creditsLeft: null, creditsError: 'ElevenLabs is not connected.' };
  try {
    return { creditsLeft: (await readAccount({ key, fetchImpl })).creditsLeft, creditsError: null };
  } catch (error) {
    return { creditsLeft: null, creditsError: authoredMessage(error, 'The ElevenLabs credits could not be read.') };
  }
}

/** GET cms/article-audio/{contentId} */
async function status(deps, { doc }) {
  const spoken = spokenText(doc);
  const record = audioRecord(doc);
  const at = deps.now();
  const [voice, used, plan] = await Promise.all([
    readArticleVoice(deps.store),
    creditsUsedThisMonth(deps.store, at),
    planCredits(deps),
  ]);
  const needed = creditsNeeded(spoken.characters);
  const cannot =
    articleRefusal(doc) ||
    textRefusal(spoken) ||
    (voice.voiceId ? null : NO_VOICE) ||
    allowanceRefusal({ used, needed, monthlyCredits: voice.monthlyCredits });
  return json(200, {
    ok: true,
    canMake: !cannot && !isMaking(record.run, at.getTime()),
    reason: cannot,
    text: { characters: spoken.characters, creditsNeeded: needed, leftOut: spoken.leftOut },
    month: { creditsUsed: used, creditsAllowed: voice.monthlyCredits },
    plan,
    voiceId: voice.voiceId || null,
    run: presentRun(record.run, at.getTime()),
    take: presentTake(record.take, spoken.textHash),
    live: presentTake(record.live, spoken.textHash),
  });
}

const audit = (deps, { user, contentId, context }, action) =>
  recordMutationAudit(deps.store, {
    action,
    actor: user,
    resource: `content:${contentId}`,
    details: {},
    now: deps.now,
    uuid: deps.uuid,
    context,
  });

/** Delete files no record names any more; a failure is logged by its code and leaves a file with no address. */
async function removeFiles({ storage }, contentId, takes, context) {
  const ids = [...new Set(takes.filter(Boolean).map((take) => take.id))];
  const results = await Promise.allSettled(ids.map((id) => storage.deleteBlob(ARTICLE_AUDIO_CONTAINER, audioFile(contentId, id))));
  for (const { reason } of results.filter((result) => result.status === 'rejected')) {
    context.warn?.(`article-audio: a file was not deleted (${errorCode(reason)})`);
  }
}

/** POST cms/article-audio/{contentId}/live */
async function putLive(deps, call) {
  const { doc, contentId, request, context } = call;
  const body = await request.json().catch(() => null);
  const { take, live, run } = audioRecord(doc);
  if (!take || body?.takeId !== take.id) {
    return json(409, { error: 'That audio is not the newest one any more. Listen to the newest, then put it live.', code: 'NOT_NEWEST' });
  }
  const refusal = articleRefusal(doc) || licenceRefusal(take);
  if (refusal) return json(409, { error: refusal, code: 'REFUSED' });
  if (live?.id !== take.id) {
    await deps.store.patchDoc(
      'content',
      contentId,
      { articleAudio: { run, take, live: take }, listenAudio: publicAudio(contentId, take) },
      { ifMatch: doc._etag }
    );
    await audit(deps, call, 'article_audio_live');
    await removeFiles(deps, contentId, [live], context);
  }
  return json(200, { ok: true, live: presentTake(take, spokenText(doc).textHash) });
}

/** DELETE cms/article-audio/{contentId} */
async function remove(deps, call) {
  const { doc, contentId, context } = call;
  const { take, live, run } = audioRecord(doc);
  if (isMaking(run, deps.now().getTime())) {
    return json(409, { error: 'Audio is being made now. Wait for it to finish, then remove it.', code: 'MAKING' });
  }
  if (doc.articleAudio !== undefined || doc.listenAudio !== undefined) {
    await deps.store.patchDoc('content', contentId, { articleAudio: undefined, listenAudio: undefined }, { ifMatch: doc._etag });
    await audit(deps, call, 'article_audio_removed');
    await removeFiles(deps, contentId, [take, live], context);
  }
  return json(200, { ok: true });
}

/** GET cms/article-audio/{contentId}/takes/{takeId} */
async function listen(deps, { doc, contentId, request }) {
  const takeId = request.params?.takeId;
  const { take, live } = audioRecord(doc);
  const known = isTakeId(takeId) && [take, live].some((kept) => kept?.id === takeId);
  const file = known ? await deps.storage.readBlobForDelivery(ARTICLE_AUDIO_CONTAINER, audioFile(contentId, takeId)) : null;
  if (!file) return json(404, { error: 'That audio was not found.' });
  return {
    status: 200,
    headers: {
      'Content-Type': 'audio/mpeg',
      'Content-Length': String(file.body.length),
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
    body: file.body,
  };
}

/**
 * @param {object} options
 * @param {{ requireRole: Function }} options.guard
 * @param {object} options.store readDoc, patchDoc, queryDocs, upsertDoc (audit)
 * @param {{ deleteBlob: Function, readBlobForDelivery: Function }} options.storage
 */
export function createArticleAudioHandlers(options) {
  const deps = {
    env: process.env,
    fetchImpl: globalThis.fetch,
    readAccount: readSubscription,
    now: () => new Date(),
    uuid: randomUUID,
    ...options,
  };
  return {
    status: route(deps, 'Failed to read the article audio', status),
    putLive: route(deps, 'Failed to put the audio live', putLive),
    remove: route(deps, 'Failed to remove the audio', remove),
    listen: route(deps, 'Failed to read the audio', listen),
  };
}
