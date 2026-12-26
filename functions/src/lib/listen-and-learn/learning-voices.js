/**
 * learning-voices.js — which ElevenLabs voices a Listen & Learn episode is
 * read in (ADR 0055).
 *
 * For each speaker, the first of these that names an ElevenLabs voice:
 *
 *   1. the book's own voice (its `voice` field, speech-settings.js);
 *   2. the voices the owner chose for Learning
 *      (`admin_config/listen_and_learn_voices`, the `learning-voices`
 *      platform setting);
 *   3. the podcast voices already chosen (`admin_config/podcast_voices`).
 *
 * A narrator, who reads a chapter alone, may have a voice of its own in 1 or
 * 2. Without one the first host's voice reads. When nothing is chosen
 * anywhere, the run stops with the "voices not chosen" sentence the podcast
 * uses, before a script is written or a credit is spent.
 *
 * A read FAILURE is not caught, for the reason podcast/voice-settings.js
 * gives: a run that cannot read its settings must not go ahead in a voice
 * nobody chose.
 */
import { ADMIN_CONFIG_PARTITION } from '../cosmos-client.js';
import { PODCAST_HOSTS, readStoredPodcastVoices } from '../podcast/voice-settings.js';
import { isElevenLabsVoiceId } from './speech/elevenlabs-voice-plan.js';
import { NARRATOR_SPEAKER, voiceSettingsOf } from './speech-settings.js';

/** The `admin_config` document the Learning choice lives in. */
export const LEARNING_VOICES_CONFIG_ID = 'listen_and_learn_voices';

/** Everyone who can speak in a Learning episode: the two hosts, and a narrator. */
export const LEARNING_SPEAKERS = Object.freeze([...PODCAST_HOSTS, NARRATOR_SPEAKER]);

/** The ElevenLabs ids among a record's speakers; anything else is left out. */
function chosenIn(record) {
  return Object.fromEntries(
    LEARNING_SPEAKERS.filter((name) => isElevenLabsVoiceId(record?.[name])).map((name) => [
      name,
      record[name],
    ])
  );
}

/**
 * The voices chosen for Learning, or null when there is no usable choice:
 * both hosts are needed, the narrator is optional.
 *
 * @param {(container: string, id: string, partition: string) => Promise<object|null>} readDoc
 * @returns {Promise<Record<string,string>|null>}
 */
export async function readStoredLearningVoices(readDoc) {
  const voices = chosenIn(
    await readDoc('admin_config', LEARNING_VOICES_CONFIG_ID, ADMIN_CONFIG_PARTITION)
  );
  return PODCAST_HOSTS.every((host) => voices[host]) ? voices : null;
}

/** The shared choice behind every book: Learning's, else the podcast's, else none. */
async function sharedVoices(readDoc) {
  const learning = await readStoredLearningVoices(readDoc);
  if (learning) return { source: 'learning', voices: learning };
  const podcast = await readStoredPodcastVoices(readDoc);
  return podcast ? { source: 'podcast', voices: podcast } : { source: null, voices: {} };
}

/**
 * The voices a book will be read in, and where they came from.
 *
 * @param {Function} readDoc
 * @param {object|null} [set] the stored book, or null for one that does not exist yet
 * @returns {Promise<{ source: 'book'|'learning'|'podcast'|null, voices: Record<string,string> }>}
 *   `source` is `book` when the book names both hosts itself, else the shared
 *   choice that filled the gaps, else null when a host still has no voice.
 */
export async function resolveLearningVoices(readDoc, set = null) {
  const settings = voiceSettingsOf(set);
  const own = chosenIn({ ...settings.speakers, [NARRATOR_SPEAKER]: settings.narrator });
  const ownsBoth = PODCAST_HOSTS.every((host) => own[host]);
  const shared = ownsBoth ? { source: 'book', voices: {} } : await sharedVoices(readDoc);
  const voices = { ...shared.voices, ...own };
  const narrator = voices[NARRATOR_SPEAKER] || voices[PODCAST_HOSTS[0]];
  if (narrator) voices[NARRATOR_SPEAKER] = narrator;
  return { source: shared.source, voices };
}

/**
 * A book's voice settings with the voices filled in, in the shape
 * `renderAudio` takes. A store that cannot read (a test's stand-in) leaves
 * them as stored.
 *
 * @param {{ readDoc?: Function }} store
 * @param {object|null} set
 */
export async function learningVoiceFor(store, set) {
  const settings = voiceSettingsOf(set);
  if (typeof store?.readDoc !== 'function') return settings;
  const { voices } = await resolveLearningVoices(store.readDoc, set);
  return {
    ...settings,
    speakers: { ...settings.speakers, ...pick(voices, PODCAST_HOSTS) },
    narrator: voices[NARRATOR_SPEAKER] || settings.narrator,
  };
}

const pick = (record, names) =>
  Object.fromEntries(names.filter((name) => record[name]).map((name) => [name, record[name]]));
