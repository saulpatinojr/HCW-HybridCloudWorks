/**
 * describe.js — a description of music the owner uploaded, from ElevenLabs
 * (`POST /v1/music/upload` with `extract_composition_plan`). It answers with a
 * plan whose sections carry lists of styles ("warm piano", "slow tempo");
 * those, once each, are the description the owner then edits.
 *
 * It costs what making music of that length costs, and ElevenLabs keeps half
 * of that when it finds copyrighted music (its docs, read 2026-12-26).
 */
import {
  ElevenLabsSpeechError,
  errorMessage,
  isPermissionAnswer,
  isQuotaExceeded,
} from '../listen-and-learn/speech/elevenlabs-account.js';
import { requestAudio } from '../listen-and-learn/speech/elevenlabs-request.js';
import { withMusicCredits } from './account.js';
import { MUSIC_MODEL, musicRefusal } from './compose.js';
import { MAX_PROMPT_CHARACTERS, MIN_PROMPT_CHARACTERS, creditsFor } from './model.js';

const UPLOAD_URL = 'https://api.elevenlabs.io/v1/music/upload';
export const COPYRIGHT_FOUND = 'copyright_found';
const MAX_STYLE_CHARACTERS = 80;

const refused = (sentence, status, code = null) => ({
  retryable: false,
  error: new ElevenLabsSpeechError(sentence, { status, code }),
});

/**
 * ElevenLabs' page for this request names no plan, but its own guide for
 * developers calls it an enterprise feature (both read 2026-12-26). Sending the
 * owner to the key's permissions would lead nowhere, so this says what is likely.
 */
const NOT_OFFERED =
  'ElevenLabs would not describe music for this account. It may offer that only on its larger plans. You can still use your file as the intro, or describe the music yourself.';

/** What a refusal of an upload means. ElevenLabs' own sentence is read, never repeated. */
export function uploadRefusal(status, bodyText) {
  if (isQuotaExceeded(status, bodyText)) return musicRefusal(status, bodyText);
  if (status === 403 || isPermissionAnswer(status, bodyText)) return refused(NOT_OFFERED, status);
  if (status < 500 && /copyright/i.test(errorMessage(bodyText))) {
    return refused(
      'ElevenLabs found copyrighted music in this file, so it was not described. It keeps half the credits for that check.',
      status,
      COPYRIGHT_FOUND
    );
  }
  if (status === 400 || status === 422) {
    return refused('ElevenLabs did not accept this file. You can still use it as the intro, or describe the music yourself.', status);
  }
  return musicRefusal(status, bodyText);
}

const listOf = (value) => (Array.isArray(value) ? value : []);
const clean = (style) =>
  typeof style === 'string' ? style.replace(/[\u0000-\u001f\u007f\s]+/g, ' ').trim().slice(0, MAX_STYLE_CHARACTERS) : '';

/** Each style once, in order: the first section's say the most about the whole piece. */
function stylesOf(plan) {
  const seen = new Map();
  for (const style of listOf(plan?.chunks).flatMap((chunk) => listOf(chunk?.positive_styles)).map(clean)) {
    if (style && !seen.has(style.toLowerCase())) seen.set(style.toLowerCase(), style);
  }
  return [...seen.values()];
}

/** The plan as a description that fits the box, or null when it says too little. */
export function descriptionFrom(plan) {
  let text = '';
  for (const style of stylesOf(plan)) {
    const next = text ? `${text}, ${style}` : style;
    if (next.length > MAX_PROMPT_CHARACTERS) break;
    text = next;
  }
  return text.length >= MIN_PROMPT_CHARACTERS ? text : null;
}

function formFor(audio) {
  const form = new FormData();
  form.append('file', new Blob([audio], { type: 'audio/mpeg' }), 'intro.mp3');
  form.append('extract_composition_plan', MUSIC_MODEL);
  return form;
}

const planIn = (answer) => {
  try {
    return JSON.parse(answer.toString('utf8'))?.composition_plan;
  } catch {
    return null;
  }
};

/**
 * @param {{ audio: Buffer, durationSeconds: number, signal?: AbortSignal|null }} options and those of withMusicCredits
 * @returns {Promise<{ description: string, credits: number, creditsEstimated: boolean }>}
 */
export async function describeMusic({ audio, durationSeconds, signal = null, ...account }) {
  const needed = creditsFor(durationSeconds);
  return withMusicCredits({ ...account, needed, what: 'describing this music' }, async (call) => {
    try {
      const answer = await requestAudio({
        ...call,
        url: UPLOAD_URL,
        body: formFor(audio),
        accept: 'application/json',
        refusal: uploadRefusal,
        signal,
      });
      const description = descriptionFrom(planIn(answer.audio));
      if (!description) {
        throw new ElevenLabsSpeechError('ElevenLabs could not describe this music. You can still use the file, or describe it yourself.');
      }
      return { description };
    } catch (error) {
      if (error?.code === COPYRIGHT_FOUND) call.onBilled(Math.ceil(needed / 2), { estimated: true });
      throw error;
    }
  });
}
