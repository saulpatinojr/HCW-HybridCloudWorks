/**
 * The voice a Listen & Learn BOOK is read in (ADR 0033 §4), and the older
 * Gemini names that stored books still hold.
 *
 * THE VOICE IS ELEVENLABS'S (ADR 0055). A book may name its own ElevenLabs
 * voices. When it does not, the voices chosen for Learning are used, and then
 * the podcast voices: learning-voices.js decides that. A book written before
 * ADR 0055 holds Gemini voice names (`Kore`, `Leda`) and perhaps
 * `provider: 'gemini'`. Those are read as "nothing chosen for this book",
 * never as an error and never as something to send: `speechArgsFor` passes
 * on nothing but ElevenLabs voice ids. The website that is live today still
 * saves the old shape, so it is still accepted.
 *
 * THE MODEL IS CHOSEN ON THE TASKS TAB (ADR 0034 slice 5, #860), under the
 * `listenAndLearnSpeech` task. A `ttsModel` in a payload and a `model` in a
 * book's voice are IGNORED on write and dropped on read. The stored
 * document's id stays named here because the config loader reads it once as a
 * migration's input (ai/containers.js restates it).
 *
 * The Gemini and Azure lists below stay for the pages that still show them
 * and for the adapters, until both are removed. Speaking rate was Azure's
 * alone; ElevenLabs reads at the voice's own pace.
 */
import { GEMINI_DEFAULT_MODEL } from './speech/gemini.js';
import { isElevenLabsVoiceId } from './speech/elevenlabs-voice-plan.js';

/**
 * The `admin_config` document the stored default lived in until slice 5
 * (header): read by the config loader as the migration's input, written by
 * nothing any more.
 */
export const LISTEN_AND_LEARN_SPEECH_CONFIG_ID = 'listen_and_learn_speech';

/**
 * The two Gemini TTS models this product has offered, in the order the
 * control showed them. `label` is the owner's wording; `tier` is the stable
 * key the tests use. Economy is the module default (gemini.js) and the
 * legacy fallback; the current reviewed recommendation lives in ai/tasks.js.
 */
export const LISTEN_AND_LEARN_GEMINI_MODELS = Object.freeze([
  Object.freeze({
    id: 'gemini-3.1-flash-tts-preview',
    tier: 'best',
    label: 'Best — newest voice, about twice the cost',
  }),
  Object.freeze({
    id: 'gemini-2.5-flash-preview-tts',
    tier: 'economy',
    label: 'Economy — cheaper',
  }),
]);

export const LISTEN_AND_LEARN_GEMINI_MODEL_IDS = Object.freeze(
  LISTEN_AND_LEARN_GEMINI_MODELS.map((m) => m.id)
);

/**
 * The model that reads when the task resolves to Gemini and names no model:
 * gemini.js's own default, which is Economy. One source, read rather than
 * restated, so the two cannot disagree.
 */
export const LISTEN_AND_LEARN_DEFAULT_MODEL = GEMINI_DEFAULT_MODEL;

// ── voices ──────────────────────────────────────────────────────────────────

/**
 * The thirty Gemini TTS voices, with the one-word descriptor the
 * speech-generation guide gives each (https://ai.google.dev/gemini-api/docs/
 * speech-generation, read 2026-09-09). The descriptor is the only thing the
 * documentation says about a voice, so it is the only thing shown.
 */
export const GEMINI_VOICES = Object.freeze(
  [
    ['Zephyr', 'Bright'],
    ['Puck', 'Upbeat'],
    ['Charon', 'Informative'],
    ['Kore', 'Firm'],
    ['Fenrir', 'Excitable'],
    ['Leda', 'Youthful'],
    ['Orus', 'Firm'],
    ['Aoede', 'Breezy'],
    ['Callirrhoe', 'Easy-going'],
    ['Autonoe', 'Bright'],
    ['Enceladus', 'Breathy'],
    ['Iapetus', 'Clear'],
    ['Umbriel', 'Easy-going'],
    ['Algieba', 'Smooth'],
    ['Despina', 'Smooth'],
    ['Erinome', 'Clear'],
    ['Algenib', 'Gravelly'],
    ['Rasalgethi', 'Informative'],
    ['Laomedeia', 'Upbeat'],
    ['Achernar', 'Soft'],
    ['Alnilam', 'Firm'],
    ['Schedar', 'Even'],
    ['Gacrux', 'Mature'],
    ['Pulcherrima', 'Forward'],
    ['Achird', 'Friendly'],
    ['Zubenelgenubi', 'Casual'],
    ['Vindemiatrix', 'Gentle'],
    ['Sadachbia', 'Lively'],
    ['Sadaltager', 'Knowledgeable'],
    ['Sulafat', 'Warm'],
  ].map(([id, descriptor]) => Object.freeze({ id, descriptor }))
);

export const GEMINI_VOICE_IDS = Object.freeze(GEMINI_VOICES.map((v) => v.id));

/**
 * A handful of Azure neural voices to offer by name. The full catalogue is
 * regional and runs to hundreds; these are the en-US voices the Azure
 * provider's own defaults sit among. Any other well-formed voice name is
 * accepted too (see `isVoiceName`), because an operator may know one.
 */
export const AZURE_VOICES = Object.freeze(
  [
    'en-US-Ava:DragonHDLatestNeural',
    'en-US-Emma:DragonHDLatestNeural',
    'en-US-AvaNeural',
    'en-US-EmmaNeural',
    'en-US-AndrewNeural',
    'en-US-BrianNeural',
    'en-US-JennyNeural',
    'en-US-AriaNeural',
    'en-US-GuyNeural',
    'en-US-DavisNeural',
  ].map((id) => Object.freeze({ id, descriptor: '' }))
);

/** The providers a book is offered. `auto` is the product's own provider and pin. */
export const VOICE_PROVIDERS = Object.freeze(['auto', 'elevenlabs']);

/** The names a save may carry: those, and the two older ones a stored book or the live website still sends (header). */
const ACCEPTED_VOICE_PROVIDERS = Object.freeze([...VOICE_PROVIDERS, 'gemini', 'azure']);

/** The two hosts every dialogue script names (script.js DEFAULT_SPEAKERS). */
export const VOICE_SPEAKERS = Object.freeze(['Maya', 'Elena']);

/** The speaker label a single-voice chapter is read under. */
export const NARRATOR_SPEAKER = 'Narrator';

export const SPEAKING_RATE = Object.freeze({ min: 0.5, max: 2, default: 1 });

/**
 * What a book with no voice of its own carries. The names are Gemini's, kept
 * because the live website draws them; since ADR 0055 they mean "nothing
 * chosen for this book" (header).
 */
export const DEFAULT_VOICE_SETTINGS = Object.freeze({
  provider: 'auto',
  speakers: Object.freeze({ Maya: 'Kore', Elena: 'Leda' }),
  narrator: 'Kore',
  language: 'en-US',
  speakingRate: SPEAKING_RATE.default,
});

/** A voice id as either provider spells one: letters, digits, `-`, `:`, `_`. */
export function isVoiceName(value) {
  return typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9:_-]{0,79}$/.test(value);
}

const LANGUAGE_PATTERN = /^[a-z]{2,3}(-[A-Z][a-z]{3})?(-[A-Z]{2}|-\d{3})?$/;

const isBlank = (value) => value === undefined || value === null || value === '';
const isRecord = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

// Each field of a voice body is checked by one function returning `{ value }`
// or `{ error }`; `normalizeVoiceSettings` runs them in the order the errors
// used to be reported and answers with the first one (PR #841).

/** A voice id for one field, or null for an absent one. */
function checkVoice(value, field, anyName) {
  if (isBlank(value)) return null;
  if (!isVoiceName(value)) return { error: `${field} is not a voice name` };
  if (!anyName && !isElevenLabsVoiceId(value) && !GEMINI_VOICE_IDS.includes(value)) {
    return {
      error:
        `${field} must be an ElevenLabs voice id, 20 letters and digits as the voice list shows it ` +
        `(the older names are still accepted: ${GEMINI_VOICE_IDS.join(', ')})`,
    };
  }
  return { value };
}

function checkProvider(raw) {
  const provider = raw === undefined ? 'auto' : String(raw);
  return ACCEPTED_VOICE_PROVIDERS.includes(provider)
    ? { value: provider }
    : { error: `voice.provider must be one of ${VOICE_PROVIDERS.join(', ')}` };
}

/** The two hosts' voices, each taking the default when not named. */
function checkSpeakers(raw, anyName) {
  const given = isRecord(raw) ? raw : {};
  const speakers = {};
  for (const speaker of VOICE_SPEAKERS) {
    const checked = checkVoice(given[speaker], `voice.speakers.${speaker}`, anyName);
    if (checked?.error) return { error: checked.error };
    speakers[speaker] = checked?.value || DEFAULT_VOICE_SETTINGS.speakers[speaker];
  }
  return { value: speakers };
}

function checkNarrator(raw, anyName) {
  const checked = checkVoice(raw, 'voice.narrator', anyName);
  if (checked?.error) return { error: checked.error };
  return { value: checked?.value || DEFAULT_VOICE_SETTINGS.narrator };
}

function checkLanguage(raw) {
  const language = isBlank(raw) ? DEFAULT_VOICE_SETTINGS.language : String(raw).trim();
  return LANGUAGE_PATTERN.test(language)
    ? { value: language }
    : { error: 'voice.language must be a BCP 47 tag such as en-US' };
}

function checkSpeakingRate(raw) {
  if (isBlank(raw)) return { value: SPEAKING_RATE.default };
  const rate = Number(raw);
  const inRange = Number.isFinite(rate) && rate >= SPEAKING_RATE.min && rate <= SPEAKING_RATE.max;
  return inRange
    ? { value: Math.round(rate * 100) / 100 }
    : { error: `voice.speakingRate must be between ${SPEAKING_RATE.min} and ${SPEAKING_RATE.max}` };
}

/**
 * A book's voice settings from an untrusted body: `{ value }` or `{ error }`.
 * Absent fields take the defaults; a present voice must be an ElevenLabs
 * voice id or one of the older names (header), so a mistyped id is refused
 * here, by sentence, and not by ElevenLabs in the middle of a run.
 * A `model` field is ignored, whatever it holds (header): the model is the
 * task's, and a client written before slice 5 still saves its book.
 *
 * @param {unknown} raw
 */
export function normalizeVoiceSettings(raw) {
  if (raw === undefined || raw === null) return { value: { ...DEFAULT_VOICE_SETTINGS } };
  if (!isRecord(raw)) return { error: 'voice must be an object' };

  const provider = checkProvider(raw.provider);
  // A book saved for Azure may hold any well-formed name; it is read as "not chosen".
  const anyName = provider.value === 'azure';
  const checks = [
    ['provider', provider],
    ['speakers', checkSpeakers(raw.speakers, anyName)],
    ['narrator', checkNarrator(raw.narrator, anyName)],
    ['language', checkLanguage(raw.language)],
    ['speakingRate', checkSpeakingRate(raw.speakingRate)],
  ];
  const failed = checks.find(([, checked]) => checked.error);
  if (failed) return { error: failed[1].error };
  return { value: Object.fromEntries(checks.map(([field, checked]) => [field, checked.value])) };
}

/**
 * The voice settings a stored book carries, defaults filled in, never an
 * error: a document written by hand with a bad voice is read as the
 * defaults rather than failing every read of the book.
 */
export function voiceSettingsOf(doc) {
  const parsed = normalizeVoiceSettings(doc?.voice);
  return parsed.value || { ...DEFAULT_VOICE_SETTINGS };
}

/**
 * The arguments `synthesizeDialogue` takes for a book's voice settings.
 * Only ElevenLabs voice ids are passed on: an older name is left out, and the
 * adapter then says the voice was not chosen, before anything is sent. A
 * narrator chapter gets the narrator voice. The model is not here: it is the
 * task's (header), handed to the switch by the job.
 *
 * @param {ReturnType<typeof voiceSettingsOf>} voice
 * @param {{ narrator?: boolean }} [options]
 */
export function speechArgsFor(voice, { narrator = false } = {}) {
  const settings = voice || DEFAULT_VOICE_SETTINGS;
  const wanted = narrator ? { [NARRATOR_SPEAKER]: settings.narrator } : settings.speakers;
  return {
    voices: Object.fromEntries(
      Object.entries(wanted).filter(([, voiceId]) => isElevenLabsVoiceId(voiceId))
    ),
    lang: settings.language,
    speakingRate: settings.speakingRate,
    provider: settings.provider === 'elevenlabs' ? settings.provider : null,
  };
}
