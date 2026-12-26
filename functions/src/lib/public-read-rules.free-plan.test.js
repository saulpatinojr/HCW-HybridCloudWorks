/**
 * The public Learning reads and the ElevenLabs free plan (ADR 0055): a take
 * made on it has no commercial licence, so it is never handed out, even if a
 * chapter with one were marked published.
 */
import { describe, it, expect } from 'vitest';
import {
  LISTEN_AND_LEARN_EPISODE_PROJECTION,
  LISTEN_AND_LEARN_LIST_FIELDS,
  LISTEN_AND_LEARN_LIST_PROJECTION,
  PUBLIC_LISTEN_AND_LEARN_EPISODE_FIELDS,
  SPEECH_LICENCE_FIELDS,
  servableListenAndLearnAudioUrl,
} from './public-read-rules.js';
import { LISTEN_AND_LEARN_COUNT_QUERY } from './public-section-counts.js';

describe('servableListenAndLearnAudioUrl', () => {
  it('hands out paid and earlier audio, and blanks a free-plan take', () => {
    const audioUrl = '/api/public/media/listenandlearn/azure/az-104/area.mp3';
    expect(servableListenAndLearnAudioUrl({ audioUrl })).toBe(audioUrl);
    expect(servableListenAndLearnAudioUrl({ audioUrl, speechFreePlan: false })).toBe(audioUrl);
    expect(servableListenAndLearnAudioUrl({ audioUrl, speechFreePlan: true })).toBe('');
    // The rule approval uses: an ElevenLabs take needs a paid plan on record.
    const take = { audioUrl, speechProvider: 'elevenlabs' };
    expect(servableListenAndLearnAudioUrl(take)).toBe('');
    expect(servableListenAndLearnAudioUrl({ ...take, speechFreePlan: false, speechTier: 'free' })).toBe('');
    expect(servableListenAndLearnAudioUrl({ ...take, speechFreePlan: false, speechTier: 'creator' })).toBe(audioUrl);
    expect(servableListenAndLearnAudioUrl({ audioUrl, speechProvider: 'gemini' })).toBe(audioUrl);
  });

  it('every read that asks it reads the plan, and no public answer carries it', () => {
    for (const sql of [LISTEN_AND_LEARN_LIST_PROJECTION, LISTEN_AND_LEARN_EPISODE_PROJECTION, LISTEN_AND_LEARN_COUNT_QUERY]) {
      for (const field of SPEECH_LICENCE_FIELDS) expect(sql).toContain(field);
    }
    for (const field of SPEECH_LICENCE_FIELDS) {
      expect(LISTEN_AND_LEARN_LIST_FIELDS).not.toContain(field);
      expect(PUBLIC_LISTEN_AND_LEARN_EPISODE_FIELDS).not.toContain(field);
    }
  });
});
