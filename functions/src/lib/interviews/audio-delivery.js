/**
 * interviews/audio-delivery.js — GET and HEAD
 * public/interview-audio/{interviewId}/{file}?t={token} (ADR 0055).
 *
 * The route is open to the internet because Plaud has no sign-in here. The
 * signed link (audio-link.js) is the whole of its access control, so:
 *
 *   1. The signature and the expiry are checked before anything is read.
 *   2. Then the interview is read, and the link must be the one its
 *      transcription is using now, for the recording it has now. When the
 *      job ends it removes the link id, and the link stops working.
 *   3. Every refusal is the same 404, so a caller learns nothing about which
 *      interviews exist or why a link failed.
 *   4. One file, never a list. Nothing is cached, here or on the way.
 *   5. Nothing about the request is logged.
 *
 * Someone who gets hold of a live link can download that one recording until
 * the job ends, and at the latest until the link expires.
 *
 * A file comes back whole or as one byte range, and a range is all that is
 * read from storage. What is sent passes through the app's memory, so a
 * recording over MAX_AUDIO_BYTES is never served (the job refuses it first,
 * with a sentence), and one instance holds at most that many bytes at a time:
 * one whole recording, or several ranges that fit together. A request over
 * that gets 503 and a Retry-After. It is counted in bytes and not in requests
 * so that a caller who fetches one file in parallel ranges is not refused.
 * A read that storage does not finish in READ_TIMEOUT_MS is stopped, so it
 * cannot keep its place for good; that caller gets the same 503.
 */
import { readKey } from '../ai/router.js';
import { errorFacts } from '../http/error-response.js';
import { parseRangeHeader, resolveRange } from '../public-media.js';
import { INTERVIEWS_AUDIO_CONTAINER, MAX_AUDIO_BYTES } from './storage.js';
import { blobPathOf, verifyAudioToken } from './audio-link.js';

const CONTENT_CONTAINER = 'content';

/** How long a refused caller is told to wait before it asks again. */
export const RETRY_AFTER_SECONDS = 20;
/**
 * The host still holds the bytes after the handler has returned, until the
 * caller has them. Nothing says when that is, so they are counted for as long
 * as sending them at this speed takes.
 */
export const HELD_BYTES_PER_SECOND = 10 * 1024 * 1024;
/** How long storage has to hand over the bytes: 100 MB takes seconds, so this is a read that is stuck. */
export const READ_TIMEOUT_MS = 60_000;
const NO_STORE = 'private, no-store';
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

const notFound = () => ({
  status: 404,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': NO_STORE },
  body: JSON.stringify({ error: 'Not found' }),
});

const tooBusy = () => ({
  status: 503,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': NO_STORE, 'Retry-After': String(RETRY_AFTER_SECONDS) },
  body: JSON.stringify({ error: 'Busy. Try again shortly.' }),
});

/** The recording bytes one instance has in memory, kept under one recording's worth. */
export function createMemoryBudget({ limit = MAX_AUDIO_BYTES, later = (fn, ms) => setTimeout(fn, ms).unref?.() } = {}) {
  let held = 0;
  return {
    take(bytes) {
      if (held + bytes > limit) return false;
      held += bytes;
      return true;
    },
    giveBack: (bytes) => void (held -= bytes),
    giveBackOnceSent: (bytes) => later(() => (held -= bytes), Math.ceil((bytes / HELD_BYTES_PER_SECOND) * 1000)),
  };
}

/**
 * Read from storage, or null when it takes too long. The signal stops the
 * download itself, which is what frees its memory; the race is for a read
 * that does not listen to it.
 */
async function readInTime(read) {
  const stop = new AbortController();
  let timer;
  const tooLong = new Promise((resolve) => {
    timer = setTimeout(() => {
      resolve(null);
      stop.abort();
    }, READ_TIMEOUT_MS);
  });
  try {
    return await Promise.race([read(stop.signal).then((part) => ({ part })), tooLong]);
  } finally {
    clearTimeout(timer);
  }
}

/** True while this interview's transcription still needs this link for this recording. */
export function linkInUse(doc, { blobPath, linkId }) {
  if (doc?.type !== 'interview') return false;
  const audio = isObject(doc.provenance?.audio) ? doc.provenance.audio : {};
  const plaud = isObject(doc.transcription?.plaud) ? doc.transcription.plaud : {};
  return !audio.deletedAt && audio.path === blobPath && plaud.linkId === linkId;
}

/** The bytes, counted while this instance has them; null when there is no room for them or storage is stuck. */
async function readHeld({ storage, budget }, blobPath, wanted, bytes) {
  if (!budget.take(bytes)) return null;
  let read = null;
  try {
    read = await readInTime((signal) =>
      storage.readBlobRangeForDelivery(INTERVIEWS_AUDIO_CONTAINER, blobPath, wanted, { signal })
    );
    return read;
  } finally {
    if (read?.part?.body) budget.giveBackOnceSent(bytes);
    else budget.giveBack(bytes);
  }
}

/** The whole file (200), one range of it (206), or 416 for a range outside it. */
async function sendBytes({ storage, budget }, request, blobPath, file, headers) {
  const range = parseRangeHeader(request.headers?.get?.('range'));
  const wanted = range ? resolveRange(range, file.contentLength) : { start: 0, end: null };
  if (!wanted) {
    return { status: 416, headers: { 'Content-Range': `bytes */${file.contentLength}`, 'Cache-Control': NO_STORE } };
  }
  const bytes = (wanted.end ?? file.contentLength - 1) - wanted.start + 1;
  const read = await readHeld({ storage, budget }, blobPath, wanted, bytes);
  if (!read) return tooBusy();
  const { part } = read;
  if (!part?.body) return notFound();
  const sized = { ...headers, 'Content-Length': String(part.body.length) };
  if (!range) return { status: 200, headers: sized, body: part.body };
  return {
    status: 206,
    headers: { ...sized, 'Content-Range': `bytes ${part.start}-${part.end}/${part.totalLength}` },
    body: part.body,
  };
}

/** The recording this request may read, or null. */
async function allowedBlob({ store, env, now }, request) {
  const interviewId = String(request?.params?.interviewId || '');
  const blobPath = blobPathOf(interviewId, request?.params?.file);
  const token = request?.query?.get?.('t');
  const linkId = verifyAudioToken(readKey(env, 'PREVIEW_SIGNING_SECRET'), { interviewId, blobPath, token, nowMs: now() });
  if (!linkId) return null;
  const doc = await store.readDoc(CONTENT_CONTAINER, interviewId, interviewId);
  return linkInUse(doc, { blobPath, linkId }) ? blobPath : null;
}

async function answer({ store, storage, env, now, budget }, request) {
  const blobPath = await allowedBlob({ store, env, now }, request);
  const file = blobPath ? await storage.headBlobForDelivery(INTERVIEWS_AUDIO_CONTAINER, blobPath) : null;
  if (!file || file.contentLength > MAX_AUDIO_BYTES) return notFound();

  const headers = {
    'Content-Type': file.contentType || 'application/octet-stream',
    'Cache-Control': NO_STORE,
    'Accept-Ranges': 'bytes',
    'X-Content-Type-Options': 'nosniff',
  };
  if (request.method === 'HEAD') {
    return { status: 200, headers: { ...headers, 'Content-Length': String(file.contentLength) } };
  }
  return sendBytes({ storage, budget }, request, blobPath, file, headers);
}

/**
 * @param {object} deps
 * @param {ReturnType<typeof createMemoryBudget>} deps.budget the instance's one
 *   budget. No default on purpose: one made here would be new each time the
 *   handlers are, and then nothing would be limited.
 */
export function createInterviewAudioHandlers({ store, storage, budget, env = process.env, now = Date.now }) {
  if (!budget) throw new TypeError('createInterviewAudioHandlers: budget is required');

  /** Any failure is the same 404; the log line says only what kind it was. */
  async function getInterviewAudio(request, context) {
    try {
      return await answer({ store, storage, env, now, budget }, request);
    } catch (error) {
      context?.error?.('getInterviewAudio: the recording could not be read', errorFacts(error));
      return notFound();
    }
  }

  return { getInterviewAudio };
}
