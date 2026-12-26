/**
 * clip.js — how long an intro is, and what an uploaded part of a file looks
 * like. It imports nothing, so the website's test can hold the browser's
 * copy (frontend/src/lib/introClip.js) to it.
 */
export const MIN_SECONDS = 3;
export const MAX_SECONDS = 10;

/** An upload is the chosen part as the browser cut it: one channel of 16-bit samples at this rate. */
export const UPLOAD_SAMPLE_RATE = 44_100;
const uploadBytes = (seconds) => seconds * UPLOAD_SAMPLE_RATE * 2;
export const MAX_UPLOAD_BYTES = uploadBytes(MAX_SECONDS);
/** The whole seconds these bytes hold, or null when they are not such a part. */
export function uploadSeconds(byteLength) {
  const seconds = byteLength / uploadBytes(1);
  return Number.isInteger(seconds) && seconds >= MIN_SECONDS && seconds <= MAX_SECONDS ? seconds : null;
}
