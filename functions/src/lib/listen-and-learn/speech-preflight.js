/**
 * speech-preflight.js — what a Listen & Learn run checks before it spends
 * anything (ADR 0055).
 *
 * The ElevenLabs adapter already refuses an episode the account cannot pay
 * for (speech/elevenlabs-account.js), but it runs after the script has been
 * written, and a certification is several episodes. So a run asks first:
 *
 *   - is a voice chosen for everyone who speaks? (free to answer)
 *   - do the credits left cover every episode of the run, each at the longest
 *     a script may be?
 *
 * Either answer stops the run before a model is called. Before each further
 * episode the run asks again for that one episode, because something else may
 * have spent the credits meanwhile. The finished episodes stay saved.
 *
 * With no speech provider configured there is nothing to check: the run goes
 * ahead and saves transcripts without audio, as it always has.
 *
 * The unit is the character. A script's ceiling is in UTF-8 bytes, which is
 * never fewer than its characters, so the check errs on the safe side.
 */
import { readSetting, resolveSpeechProvider } from './speech/index.js';
import {
  ElevenLabsSpeechError,
  QUOTA_EXCEEDED,
  creditShortfall,
  creditsNeeded,
  readSubscription,
} from './speech/elevenlabs-account.js';
import { VOICES_NOT_CHOSEN, voicesNotChosenMessage } from './speech/elevenlabs.js';
import { NARRATOR_SPEAKER, VOICE_SPEAKERS, speechArgsFor } from './speech-settings.js';

const numberFormat = new Intl.NumberFormat('en-US');

/** Whether an error is "the credits ran out", from the pre-flight or from ElevenLabs. */
export const isOutOfCredits = (err) => err?.code === QUOTA_EXCEEDED;

/** The product's provider for this run, or null: none configured, or a pin that cannot run. */
function providerFor(env, provider) {
  try {
    return resolveSpeechProvider(env, { product: 'listenAndLearn', provider });
  } catch (err) {
    if (err?.name === 'SpeechNotConfiguredError') return null;
    throw err;
  }
}

/** How many whole episodes the account can still pay for. */
function episodesCovered({ limit, used, overage }, perEpisode) {
  if (!perEpisode) return 0;
  return Math.max(0, Math.floor((limit - used + overage) / perEpisode));
}

/** The refusal of a run the credits do not cover, with what would fit. */
function runShortfallMessage(shortfall, { episodes, perEpisode }) {
  const covered = episodesCovered(shortfall, perEpisode);
  const reset = shortfall.resetAt
    ? `The allowance resets on ${shortfall.resetAt.slice(0, 10)} (UTC).`
    : 'ElevenLabs did not say when the allowance resets.';
  const fits =
    covered > 0
      ? `The credits cover ${covered} of them at most, so choose ${covered === 1 ? 'one area' : `up to ${covered} areas`}, or run it again after the reset.`
      : 'They do not cover one full-length episode, so run it again after the reset or on a larger plan.';
  const what = episodes === 1 ? 'this episode may need' : `these ${episodes} episodes may need`;
  return (
    `ElevenLabs has ${numberFormat.format(shortfall.left)} credits left and ${what} ` +
    `${numberFormat.format(shortfall.needed)}. ${episodes === 1 ? '' : `${fits} `}${reset} ` +
    'Nothing was sent, so no credits were spent.'
  );
}

/**
 * Refuse a run that cannot finish, before it spends.
 *
 * @param {object} params
 * @param {object} params.env
 * @param {object} params.voice the resolved voice settings (learning-voices.js)
 * @param {number} params.characters the most characters one episode may post
 * @param {number} [params.episodes] how many episodes the run will render
 * @param {boolean} [params.narrator] one narrator rather than two hosts
 * @param {Function} [params.readAccount] `readSubscription`; injected by tests
 * @returns {Promise<{ creditsLeft: number, needed: number }|null>} null when no provider will run
 * @throws {ElevenLabsSpeechError} `voices_not_chosen`, `quota_exceeded` or `subscription_unavailable`
 */
export async function assertSpeechAffordable({
  env,
  voice,
  characters,
  episodes = 1,
  narrator = false,
  readAccount = readSubscription,
}) {
  const args = speechArgsFor(voice, { narrator });
  if (!providerFor(env, args.provider)) return null;

  const speakers = narrator ? [NARRATOR_SPEAKER] : VOICE_SPEAKERS;
  const unchosen = speakers.filter((name) => !args.voices[name]);
  if (unchosen.length > 0) {
    throw new ElevenLabsSpeechError(voicesNotChosenMessage(unchosen), { code: VOICES_NOT_CHOSEN });
  }

  const account = await readAccount({ key: readSetting(env, 'ELEVENLABS_API_KEY') });
  const perEpisode = creditsNeeded(characters);
  const needed = perEpisode * episodes;
  const shortfall = creditShortfall(account, needed);
  if (shortfall) {
    throw new ElevenLabsSpeechError(
      runShortfallMessage({ ...shortfall, used: account.creditsUsed }, { episodes, perEpisode }),
      { code: QUOTA_EXCEEDED, details: { preflight: true, ...shortfall } }
    );
  }
  return { creditsLeft: account.creditsLeft, needed };
}

/** What an area that was not started is reported with. */
export const NOT_STARTED_OUT_OF_CREDITS =
  'Not started: the ElevenLabs credits ran out before this episode. The finished episodes are saved.';

