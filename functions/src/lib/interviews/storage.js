/**
 * storage.js — where an interview's recording and transcripts live.
 *
 * One private container, two prefixes: the lifecycle rule in infra/storage.tf
 * expires `audio/` after the owner's retention and never touches
 * `transcripts/` (ADR 0040, D10). Nothing else writes here, and nothing
 * public reads here: the container is in neither PUBLIC_MEDIA_CONTAINERS nor
 * UPLOAD_CONTAINERS on purpose.
 */

export const INTERVIEWS_AUDIO_CONTAINER = 'interviews-audio';

export const AUDIO_TYPES = Object.freeze({
  'audio/mpeg': 'mp3',
  'audio/mp4': 'm4a',
  'audio/wav': 'wav',
});

// Browsers and recorders spell the same three types several ways. The
// canonical type is what is stored and checked against the extension.
const AUDIO_TYPE_ALIASES = Object.freeze({
  'audio/mp3': 'audio/mpeg',
  'audio/x-mp3': 'audio/mpeg',
  'audio/mpeg3': 'audio/mpeg',
  'audio/x-m4a': 'audio/mp4',
  'audio/m4a': 'audio/mp4',
  'audio/x-wav': 'audio/wav',
  'audio/wave': 'audio/wav',
  'audio/vnd.wave': 'audio/wav',
});

export function canonicalAudioType(contentType) {
  const base = String(contentType || '').split(';')[0].trim().toLowerCase();
  const type = AUDIO_TYPE_ALIASES[base] || base;
  return Object.hasOwn(AUDIO_TYPES, type) ? type : null;
}

/**
 * The largest recording taken. Its only use is to be transcribed, and Plaud
 * downloads it through this app (audio-delivery.js), which holds a whole
 * answer in memory: an instance has 2 GB, the file is copied on its way out,
 * and the admin site runs on the same instance. An hour of MP3 or M4A at
 * 128 kbps is about 58 MB. The website has the same number
 * (frontend/src/lib/interviewAudioFile.js), and a test there pins it.
 */
export const MAX_AUDIO_BYTES = 100 * 1024 * 1024;

export function audioBlobPath(interviewId, uploadId, ext) {
  return `audio/${interviewId}/${uploadId}.${ext}`;
}

/**
 * Six hours: the longest recording Plaud tells the speakers apart in
 * (docs.plaud.ai, read 2026-12-26), and an interview needs its speakers.
 */
export const MAX_AUDIO_SECONDS = 21_600;

export function transcriptBlobPath(interviewId, version) {
  return `transcripts/${interviewId}/v${version}.json`;
}

export function transcriptPartPath(interviewId, version, windowIndex) {
  return `transcripts/${interviewId}/v${version}.parts/${String(windowIndex).padStart(3, '0')}.json`;
}
