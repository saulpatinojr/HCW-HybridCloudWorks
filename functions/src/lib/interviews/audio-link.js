/**
 * interviews/audio-link.js — the one link through which Plaud can fetch an
 * interview's recording (ADR 0055).
 *
 * The recording is in a private container, and Plaud takes only an https
 * address it can download from. So the transcription job makes a link for
 * exactly one file:
 *
 *   {PUBLIC_API_ORIGIN}/api/public/interview-audio/{interviewId}/{file}?t={token}
 *   token = `${expMs}.${linkId}.${HMAC-SHA256}`
 *
 * What the signature covers: the interview, the full blob path, the random
 * link id and the expiry. Change any of them and the check fails.
 *
 * Why the key is derived first. The same server secret also signs staging
 * previews (lib/public-preview.js). Each use signs with its own key, made
 * from the secret and a fixed purpose string, so a preview token can never
 * open a recording and a recording token can never open a preview.
 *
 * The link id is also stored on the interview while the job needs it
 * (`transcription.plaud.linkId`). audio-delivery.js serves nothing once it
 * is gone, so the link dies with the job and not only with the clock.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import { AUDIO_TYPES, audioBlobPath } from './storage.js';

/** Changing this string makes every link already given out stop working. */
const PURPOSE = 'hcw:interview-audio:v1';

/** Long enough for Plaud to start and finish the download; far short of a day. */
export const AUDIO_LINK_TTL_MS = 6 * 60 * 60 * 1000;

/** How far apart the clocks of two instances may be: one makes the link, another checks it. */
export const CLOCK_DIFFERENCE_MS = 5 * 60 * 1000;

export const AUDIO_LINK_ROUTE = 'public/interview-audio/{interviewId}/{file}';

const INTERVIEW_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;
const FILE_NAME = new RegExp(`^([A-Za-z0-9][A-Za-z0-9_-]{0,127})\\.(${Object.values(AUDIO_TYPES).join('|')})$`);
const LINK_ID = /^[A-Za-z0-9-]{16,64}$/;
const TOKEN = /^(\d{13})\.([A-Za-z0-9-]{16,64})\.([0-9a-f]{64})$/;

/**
 * The blob a request names, or null when the names are not ones this site
 * mints. No slash can get through, so a request cannot reach a transcript or
 * another interview's folder.
 */
export function blobPathOf(interviewId, file) {
  const match = FILE_NAME.exec(String(file || ''));
  if (!match || !INTERVIEW_ID.test(String(interviewId || ''))) return null;
  return audioBlobPath(interviewId, match[1], match[2]);
}

function signatureOf(secret, { interviewId, blobPath, linkId, expMs }) {
  const key = createHmac('sha256', secret).update(PURPOSE).digest();
  return createHmac('sha256', key).update(JSON.stringify([interviewId, blobPath, linkId, expMs])).digest('hex');
}

/** The token for one recording. Exposed for the tests; the job uses `audioLinkFor`. */
export function signAudioToken(secret, { interviewId, blobPath, linkId, expMs }) {
  return `${expMs}.${linkId}.${signatureOf(secret, { interviewId, blobPath, linkId, expMs })}`;
}

/**
 * The link id inside a token that is genuine, unexpired and made for this
 * recording; null for every other token. The compare takes the same time
 * whatever the difference is.
 *
 * @returns {string|null}
 */
export function verifyAudioToken(secret, { interviewId, blobPath, token, nowMs }) {
  const match = TOKEN.exec(String(token || ''));
  if (!secret || !blobPath || !match) return null;
  const expMs = Number(match[1]);
  if (expMs <= nowMs || expMs > nowMs + AUDIO_LINK_TTL_MS + CLOCK_DIFFERENCE_MS) return null;
  const expected = signatureOf(secret, { interviewId, blobPath, linkId: match[2], expMs });
  return timingSafeEqual(Buffer.from(match[3]), Buffer.from(expected)) ? match[2] : null;
}

/** The API's own https address, or '' when the setting is missing or is not one. */
export function publicApiOrigin(env) {
  const origin = String(env?.PUBLIC_API_ORIGIN || '').trim().replace(/\/+$/, '');
  return /^https:\/\/[^/]+$/.test(origin) ? origin : '';
}

/**
 * The link for one recording, or null when it cannot be made: no secret, no
 * public address, or a path that is not this interview's recording.
 *
 * @param {{ secret: string, origin: string, interviewId: string, blobPath: string, linkId: string, nowMs: number }} args
 * @returns {string|null}
 */
export function audioLinkFor({ secret, origin, interviewId, blobPath, linkId, nowMs }) {
  const file = String(blobPath || '').split('/').pop();
  if (!secret || !origin || !LINK_ID.test(String(linkId || ''))) return null;
  if (blobPathOf(interviewId, file) !== blobPath) return null;
  const token = signAudioToken(secret, { interviewId, blobPath, linkId, expMs: nowMs + AUDIO_LINK_TTL_MS });
  return `${origin}/api/public/interview-audio/${interviewId}/${file}?t=${token}`;
}
