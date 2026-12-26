/**
 * Whose voices read a Listen & Learn episode (ADR 0055): the book's, then the
 * ones chosen for Learning, then the podcast's, speaker by speaker.
 */
import { describe, it, expect, vi } from 'vitest';
import {
  LEARNING_VOICES_CONFIG_ID,
  learningVoiceFor,
  readStoredLearningVoices,
  resolveLearningVoices,
} from './learning-voices.js';
import { speechArgsFor } from './speech-settings.js';

const id = (n) => `Voice${String(n).padStart(15, '0')}`;
const PODCAST = { Maya: id(1), Elena: id(2) };
const LEARNING = { Maya: id(3), Elena: id(4) };

const reader = (docs) => vi.fn(async (_container, docId) => docs[docId] ?? null);
const both = () => reader({ podcast_voices: PODCAST, [LEARNING_VOICES_CONFIG_ID]: LEARNING });

describe('resolveLearningVoices', () => {
  it('uses the Learning choice, and the podcast’s when there is none; the first host narrates', async () => {
    expect(await resolveLearningVoices(both())).toEqual({
      source: 'learning',
      voices: { ...LEARNING, Narrator: LEARNING.Maya },
    });
    expect(await resolveLearningVoices(reader({ podcast_voices: PODCAST }))).toEqual({
      source: 'podcast',
      voices: { ...PODCAST, Narrator: PODCAST.Maya },
    });
    expect(await resolveLearningVoices(reader({}))).toEqual({ source: null, voices: {} });
  });

  it('a book’s own ElevenLabs voices come first; its older names choose nothing', async () => {
    const own = { voice: { speakers: { Maya: id(5), Elena: id(6) }, narrator: id(7) } };
    const readDoc = both();
    expect(await resolveLearningVoices(readDoc, own)).toEqual({
      source: 'book',
      voices: { Maya: id(5), Elena: id(6), Narrator: id(7) },
    });
    expect(readDoc).not.toHaveBeenCalled();

    const mixed = { voice: { provider: 'gemini', speakers: { Maya: id(5), Elena: 'Leda' }, narrator: 'Kore' } };
    expect((await resolveLearningVoices(both(), mixed)).voices).toEqual({
      Maya: id(5),
      Elena: LEARNING.Elena,
      Narrator: id(5),
    });
  });

  it('half a Learning choice is no choice', async () => {
    expect(await readStoredLearningVoices(reader({ [LEARNING_VOICES_CONFIG_ID]: { Maya: id(3) } }))).toBeNull();
  });

  it('a failed read is thrown, so a run never goes ahead in a voice nobody chose', async () => {
    const down = new Error('down');
    await expect(resolveLearningVoices(async () => Promise.reject(down))).rejects.toBe(down);
  });
});

describe('learningVoiceFor', () => {
  it('fills an old Gemini book so that synthesis gets ElevenLabs voices, for the hosts and a narrator', async () => {
    const book = { voice: { provider: 'gemini', speakers: { Maya: 'Kore', Elena: 'Leda' }, narrator: 'Puck', language: 'en-GB' } };
    const voice = await learningVoiceFor({ readDoc: both() }, book);
    expect(speechArgsFor(voice)).toEqual({ voices: LEARNING, lang: 'en-GB', speakingRate: 1, provider: null });
    expect(speechArgsFor(voice, { narrator: true }).voices).toEqual({ Narrator: LEARNING.Maya });
  });
});
