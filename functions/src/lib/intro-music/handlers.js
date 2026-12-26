/**
 * handlers.js — the intro music card in Platform Settings → Audio (ADR 0056).
 *
 *   GET    cms/intro-music                    the record
 *   PUT    cms/intro-music                    save the draft and set the switches
 *                                             { saveDraft?: trackId, useFor?: { podcast, learning } }
 *   DELETE cms/intro-music                    remove the saved music and the draft, switches off
 *   GET    cms/intro-music/tracks/{trackId}   listen, privately
 *
 * Making one is the `make-intro-music` job. Editor, as the podcast and
 * Learning voices on the same page are. Not on an agent key's list.
 */
import { randomUUID } from 'node:crypto';
import { recordMutationAudit } from '../audit.js';
import { readJsonBodyWithin } from '../http/bounded-body.js';
import { AuthoredError, authoredMessage, errorResponse, isAuthoredError } from '../http/error-response.js';
import { assertOnlyKeys, fail, isPlainObject } from '../platform-setting-checks.js';
import { INTRO_MUSIC_CONTAINER, introRecord, isMaking, presentIntro, readIntroDoc, trackFile } from './model.js';
import { changeIntro, removeUnusedTracks } from './record.js';

const ROLE = 'editor';
const BODY_MAX_BYTES = 1024;

const json = (status, body) => ({
  status,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' },
  body: JSON.stringify(body),
});

function route(deps, sentence, work) {
  return async (request, context) => {
    const auth = await deps.guard.requireRole(request, ROLE);
    if (auth.error) return auth.error;
    try {
      return await work(deps, { request, context, user: auth.user });
    } catch (error) {
      if (isAuthoredError(error)) return json(400, { error: authoredMessage(error, sentence) });
      return errorResponse(context, sentence, error, 500, request);
    }
  };
}

const answer = (deps, doc) => json(200, { ok: true, intro: presentIntro(doc, deps.now().getTime()) });

const audit = (deps, { user, context }, action, details = {}) =>
  recordMutationAudit(deps.store, {
    action,
    actor: user,
    resource: 'admin_config:intro_music',
    details,
    now: deps.now,
    uuid: deps.uuid,
    context,
  });

const read = async (deps) => answer(deps, await readIntroDoc(deps.store));

/** The switches a PUT names, checked; a key left out keeps its value. */
function switchesFrom(value) {
  if (value === undefined) return {};
  if (!isPlainObject(value)) fail('useFor must be an object');
  assertOnlyKeys(value, ['podcast', 'learning'], 'useFor');
  if (Object.values(value).some((on) => typeof on !== 'boolean')) fail('Each switch in useFor must be true or false');
  return value;
}

async function save(deps, call) {
  const body = await readJsonBodyWithin(call.request, BODY_MAX_BYTES);
  if (body.tooLarge || !isPlainObject(body.body)) fail('Body must be a small JSON object');
  assertOnlyKeys(body.body, ['saveDraft', 'useFor'], 'body');
  const { saveDraft } = body.body;
  const switches = switchesFrom(body.body.useFor);
  const { before, after } = await changeIntro(deps.store, (record) => {
    if (saveDraft !== undefined && saveDraft !== record.draft?.id) {
      throw new AuthoredError('That music is not the newest any more. Listen to the newest, then save it.');
    }
    const next = {
      ...record,
      ...(saveDraft === undefined ? {} : { saved: record.draft, draft: null }),
      useFor: { ...record.useFor, ...switches },
    };
    if (!next.saved && (next.useFor.podcast || next.useFor.learning)) {
      throw new AuthoredError('Save some music first, then turn it on.');
    }
    return next;
  });
  await audit(deps, call, 'intro_music_saved', { newMusic: saveDraft !== undefined, ...after.useFor });
  await removeUnusedTracks({ storage: deps.storage, log: call.context }, before, after);
  return answer(deps, after);
}

async function remove(deps, call) {
  const { before, after } = await changeIntro(deps.store, (record) => {
    if (isMaking(record.run, deps.now().getTime())) {
      throw new AuthoredError('Music is being made now. Wait for it to finish, then remove it.');
    }
    return introRecord(null);
  });
  await audit(deps, call, 'intro_music_removed');
  await removeUnusedTracks({ storage: deps.storage, log: call.context }, before, after);
  return answer(deps, after);
}

async function listen(deps, { request }) {
  const { draft, saved } = introRecord(await readIntroDoc(deps.store));
  const track = [draft, saved].find((kept) => kept && kept.id === request.params?.trackId);
  const file = track ? await deps.storage.readBlobForDelivery(INTRO_MUSIC_CONTAINER, trackFile(track.id)) : null;
  if (!file) return json(404, { error: 'That music was not found.' });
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
 * @param {object} options guard; store (readDoc, createDoc, replaceDocIfMatch, upsertDoc);
 *   storage (deleteBlob, readBlobForDelivery)
 */
export function createIntroMusicHandlers(options) {
  const deps = { now: () => new Date(), uuid: randomUUID, ...options };
  return {
    read: route(deps, 'Failed to read the intro music', read),
    save: route(deps, 'Failed to save the intro music', save),
    remove: route(deps, 'Failed to remove the intro music', remove),
    listen: route(deps, 'Failed to read the music', listen),
  };
}
