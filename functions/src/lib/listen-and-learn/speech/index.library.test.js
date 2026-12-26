/**
 * The speech switch's Audio Library additions (ADR 0033 §4): a book's own
 * provider is held to the product rule, language and rate reach the Azure
 * adapter's SSML, and the Advanced section's description of the
 * providers is read from the switch rather than remembered.
 */
import { describe, it, expect } from 'vitest';
import {
  describeSpeechProviders,
  estimateSpeechCostUsd,
  resolveSpeechProvider,
} from './index.js';
import { buildSsml } from './azure.js';

const GEMINI = { GEMINI_API_KEY: 'g' };
const BOTH = { ...GEMINI, ELEVENLABS_API_KEY: 'e' };
const LL = { product: 'listenAndLearn' };

describe('a book’s provider', () => {
  it('is used when it is the product’s, and an older name reads as not set (ADR 0055)', () => {
    expect(resolveSpeechProvider(BOTH, { ...LL, provider: 'elevenlabs' }).name).toBe('elevenlabs');
    for (const old of ['gemini', 'azure', null]) {
      expect(resolveSpeechProvider(BOTH, { ...LL, provider: old }).name).toBe('elevenlabs');
    }
  });

  it('fails by sentence when it is not configured or not the product’s', () => {
    expect(() => resolveSpeechProvider(GEMINI, { ...LL, provider: 'elevenlabs' })).toThrow(
      /asks for "elevenlabs", which is not configured \(ELEVENLABS_API_KEY/
    );
    expect(() => resolveSpeechProvider(BOTH, { ...LL, provider: 'polly' })).toThrow(
      /not a Listen & Learn provider/
    );
    expect(
      estimateSpeechCostUsd({ ...LL, ceilingBytes: 100, provider: 'elevenlabs', env: GEMINI })
    ).toBeNull();
  });
});

describe('language and rate', () => {
  it('reach the Azure SSML as xml:lang and a prosody rate, and 1 leaves the pace unmarked', () => {
    const turns = [{ speaker: 'Maya', text: 'Hi' }];
    const voices = { Maya: 'en-US-AvaNeural' };
    expect(buildSsml(turns, { voices, lang: 'en-GB', speakingRate: 1.25 })).toContain(
      '<prosody rate="125%">Hi</prosody>'
    );
    expect(buildSsml(turns, { voices, lang: 'en-GB', speakingRate: 1.25 })).toContain(
      'xml:lang="en-GB"'
    );
    expect(buildSsml(turns, { voices, speakingRate: 1 })).not.toContain('prosody');
  });

});

describe('describeSpeechProviders', () => {
  it('says which providers are configured, which the product may use, and which would run', () => {
    const described = describeSpeechProviders(BOTH, LL);
    expect(described.order).toEqual(['elevenlabs']);
    expect(described.wouldRun).toBe('elevenlabs');
    expect(described.pinError).toBeNull();
    expect(described.pin).toEqual({
      setting: 'LISTEN_AND_LEARN_TTS_PROVIDER',
      value: null,
      ignored: null,
    });
    const byId = Object.fromEntries(described.providers.map((p) => [p.id, p]));
    expect(byId.elevenlabs).toMatchObject({ configured: true, allowed: true, reason: null });
    expect(byId.gemini).toMatchObject({ configured: true, allowed: false });
    expect(byId.gemini.reason).toMatch(/ElevenLabs is the voice/);
    expect(byId.azure.requirement).toMatch(/AZURE_SPEECH_KEY/);
  });

  it('says that an older pin is ignored, without an error and without showing it as the pin', () => {
    const described = describeSpeechProviders(
      { ...BOTH, LISTEN_AND_LEARN_TTS_PROVIDER: 'gemini' },
      LL
    );
    expect(described).toMatchObject({
      wouldRun: 'elevenlabs',
      pinError: null,
      pin: { value: null, ignored: 'gemini' },
    });
  });

  it('reports an unusable pin as a sentence instead of throwing', () => {
    const described = describeSpeechProviders(
      { ...GEMINI, LISTEN_AND_LEARN_TTS_PROVIDER: 'elevenlabs' },
      LL
    );
    expect(described.wouldRun).toBeNull();
    expect(described.pinError).toMatch(/pins "elevenlabs", which is not configured/);
    expect(described.pin.value).toBe('elevenlabs');
  });

  it('with nothing configured says so without a provider', () => {
    const described = describeSpeechProviders({}, LL);
    expect(described.wouldRun).toBeNull();
    expect(described.providers.every((p) => !p.configured)).toBe(true);
  });
});
