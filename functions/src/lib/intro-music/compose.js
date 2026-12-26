/**
 * compose.js — one piece of instrumental music from ElevenLabs
 * (`POST /v1/music`), made into an intro by sound.js.
 *
 * It asks for raw samples and not for an MP3, because a fade has to be drawn
 * on samples. ElevenLabs offers some rates on some plans only, so a refusal
 * that names the format is followed by one try at a lower rate; a refused
 * request is not charged.
 *
 * The music may be used in podcasts and online courses, with no credit line,
 * from the Starter plan up (the music terms, read 2026-12-26). The free plan
 * may not, so it is refused before anything is sent.
 */
import {
  API_KEYS_PAGE,
  ElevenLabsSpeechError,
  assertCreditsCover,
  dialogueRefusal,
  errorMessage,
  invalidateSubscription,
  isPermissionAnswer,
  isQuotaExceeded,
} from '../listen-and-learn/speech/elevenlabs-account.js';
import { requestAudio } from '../listen-and-learn/speech/elevenlabs-request.js';
import { readSetting } from '../listen-and-learn/speech/read-setting.js';
import { creditsFor } from './model.js';
import { introFromPcm } from './sound.js';

const MUSIC_URL = 'https://api.elevenlabs.io/v1/music';
export const MUSIC_MODEL = 'music_v2_5';
const SAMPLE_RATES = [48_000, 24_000];
const FORMAT_REFUSED = 'format_refused';

/** The refusals music has sentences of its own for, first match wins. */
const REFUSALS = [
  {
    when: (_status, bodyText) => /output.?format|sample.?rate|\bpcm_/i.test(errorMessage(bodyText)),
    says: 'Your ElevenLabs plan does not offer the sound format an intro needs.',
    code: FORMAT_REFUSED,
  },
  {
    when: isPermissionAnswer,
    says: `The ElevenLabs key has no access to Music. Turn it on for this key at ${API_KEYS_PAGE}, then try again.`,
  },
  { when: (status) => status === 402, says: 'Making music needs a paid ElevenLabs plan.' },
  {
    when: (status) => status === 400 || status === 422,
    says: 'ElevenLabs did not accept that description. Describe the mood, instruments and pace, without naming an artist, a song or a label.',
  },
];

/** What a refusal from the music endpoint means. ElevenLabs' own sentence is read, never repeated. */
export function musicRefusal(status, bodyText) {
  const own = isQuotaExceeded(status, bodyText) ? null : REFUSALS.find(({ when }) => when(status, bodyText));
  if (!own) return dialogueRefusal(status, bodyText);
  return { retryable: false, error: new ElevenLabsSpeechError(own.says, { status, code: own.code ?? null }) };
}

/** The samples at the best rate the plan offers. */
async function requestSamples({ prompt, seconds, ...call }) {
  for (const sampleRate of SAMPLE_RATES) {
    try {
      const answer = await requestAudio({
        ...call,
        url: `${MUSIC_URL}?output_format=pcm_${sampleRate}`,
        body: { prompt, music_length_ms: seconds * 1000, force_instrumental: true, model_id: MUSIC_MODEL },
        accept: '*/*',
        refusal: musicRefusal,
      });
      return { ...answer, sampleRate };
    } catch (error) {
      if (error?.code !== FORMAT_REFUSED || sampleRate === SAMPLE_RATES.at(-1)) throw error;
    }
  }
  throw new ElevenLabsSpeechError('No sound format was available.');
}

/**
 * @returns {Promise<{ audio: Buffer, durationSeconds: number, credits: number, creditsEstimated: boolean }>}
 */
export async function composeIntro({
  prompt,
  seconds,
  env = process.env,
  fetchImpl = fetch,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  signal = null,
  onSpent = async () => {},
}) {
  const key = readSetting(env, 'ELEVENLABS_API_KEY');
  if (!key) throw new ElevenLabsSpeechError('ELEVENLABS_API_KEY is not configured');
  const needed = creditsFor(seconds);
  const subscription = await assertCreditsCover({ key, characters: needed, what: 'this music', fetchImpl, sleep });
  if (subscription.freePlan) {
    throw new ElevenLabsSpeechError('Making music needs a paid ElevenLabs plan. Nothing was sent, so no credits were spent.');
  }
  let spent = null;
  const onBilled = (billed) => {
    spent = { credits: billed ?? needed, creditsEstimated: billed === null };
  };
  try {
    const answer = await requestSamples({ prompt, seconds, key, fetchImpl, sleep, signal, onBilled });
    const intro = introFromPcm(answer.audio, { sampleRate: answer.sampleRate, seconds });
    if (!intro) {
      throw new ElevenLabsSpeechError('ElevenLabs answered, but not with music of the length asked for. Try again.');
    }
    return { ...intro, ...spent };
  } finally {
    invalidateSubscription(key);
    if (spent) await onSpent(spent);
  }
}
