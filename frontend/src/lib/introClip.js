/**
 * A few seconds cut out of a music file, in the browser (ADR 0056). The
 * browser opens the file, so any kind it can play works, and only the chosen
 * part is sent: one channel of 16-bit samples at 44,100 a second, which is
 * what the server's upload route takes (functions/src/lib/intro-music/model.js).
 */
import { readAudioDuration } from './interviewAudioFile';

export const CLIP_RATE = 44_100;
export const MAX_MUSIC_BYTES = 50 * 1024 * 1024;
const TOO_LONG = 'Music files can be up to 15 minutes long.';
/** An open file takes about 23 MB of memory a minute, so a long one could stop the page. */
export const MAX_MUSIC_SECONDS = 15 * 60;

const UNREADABLE = 'This file could not be opened as music. Try an MP3, M4A or WAV file.';

/** Why this file is not opened, or ''. */
export function musicFileProblem(file) {
  if (!file?.size) return 'The file is empty.';
  return file.size > MAX_MUSIC_BYTES
    ? 'Music files must be 50 MB or smaller. Save it as MP3 and try again.'
    : '';
}

/**
 * Open a music file.
 *
 * @param {File} file
 * @param {{ minSeconds: number }} limits the server's answer
 * @returns {Promise<AudioBuffer>}
 */
export async function openMusic(file, { minSeconds }) {
  const problem = musicFileProblem(file);
  if (problem) throw new Error(problem);
  // Read from the file's own headers first: opening a long file is what costs the memory.
  // A file whose headers do not say is opened, and measured then.
  const seconds = await readAudioDuration(file, { timeoutMs: 5000 }).catch(() => 0);
  if (seconds > MAX_MUSIC_SECONDS) throw new Error(TOO_LONG);
  let music;
  try {
    // An offline context opens a file without asking for the speakers.
    const context = new OfflineAudioContext(1, 1, CLIP_RATE);
    music = await context.decodeAudioData(await file.arrayBuffer());
  } catch {
    throw new Error(UNREADABLE);
  }
  if (music.duration > MAX_MUSIC_SECONDS) throw new Error(TOO_LONG);
  if (music.duration < minSeconds)
    throw new Error(`Choose music of ${minSeconds} seconds or more.`);
  return music;
}

/** Why this part cannot be cut, or ''. `limits` is the server's answer. */
export function partProblem({ start, seconds, duration, limits }) {
  if (!Number.isInteger(seconds) || seconds < limits.minSeconds || seconds > limits.maxSeconds) {
    return `Choose ${limits.minSeconds} to ${limits.maxSeconds} seconds.`;
  }
  if (!Number.isFinite(start) || start < 0) return 'Start at 0 or later.';
  if (start + seconds <= duration) return '';
  return `The file ends before this part does. ${start > 0 ? 'Start earlier.' : 'Choose a shorter length.'}`;
}

/** Numbers from -1 to 1 as 16-bit samples, low byte first. */
export function toSamples(floats) {
  const view = new DataView(new ArrayBuffer(floats.length * 2));
  floats.forEach((value, i) => {
    view.setInt16(i * 2, Math.round(Math.max(-1, Math.min(1, value)) * 32767), true);
  });
  return new Uint8Array(view.buffer);
}

/**
 * The chosen part as raw samples.
 *
 * @param {AudioBuffer} music
 * @param {{ start: number, seconds: number }} part
 * @returns {Promise<Uint8Array>}
 */
export async function cutPart(music, { start, seconds }) {
  const context = new OfflineAudioContext(1, seconds * CLIP_RATE, CLIP_RATE);
  const source = context.createBufferSource();
  source.buffer = music;
  source.connect(context.destination);
  source.start(0, start, seconds);
  const cut = await context.startRendering();
  return toSamples(cut.getChannelData(0));
}

/** Raw samples as a WAV file, so the part can be heard before it is sent. */
export function wavOf(samples) {
  const view = new DataView(new ArrayBuffer(44));
  const text = (at, word) =>
    [...word].forEach((c, i) => {
      view.setUint8(at + i, c.charCodeAt(0));
    });
  text(0, 'RIFF');
  view.setUint32(4, 36 + samples.length, true);
  text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, CLIP_RATE, true);
  view.setUint32(28, CLIP_RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, samples.length, true);
  return new Blob([view.buffer, samples], { type: 'audio/wav' });
}
