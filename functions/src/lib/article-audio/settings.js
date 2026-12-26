/**
 * settings.js — the voice articles are read in, and how many ElevenLabs
 * credits they may use in a month (ADR 0056). Stored in
 * `admin_config/article_voice` and edited in Platform Settings → Audio
 * (`article-voice`). The allowance is there so articles cannot use up what the
 * podcast and Learning need from the same plan.
 *
 * There is no fallback to the podcast's voices: an article is the owner's own
 * words, so nobody else's voice reads it until the owner says so.
 */
import { ADMIN_CONFIG_PARTITION } from '../cosmos-client.js';
import { isElevenLabsVoiceId } from '../listen-and-learn/speech/elevenlabs-voice-plan.js';
import { assertOnlyKeys, fail, isPlainObject } from '../platform-setting-checks.js';

export const ARTICLE_VOICE_CONFIG_ID = 'article_voice';
/** About two long articles. */
export const DEFAULT_MONTHLY_CREDITS = 20_000;
export const MAX_MONTHLY_CREDITS = 10_000_000;

export const emptyArticleVoice = () => ({ voiceId: '', monthlyCredits: DEFAULT_MONTHLY_CREDITS });

const isAllowance = (value) => Number.isInteger(value) && value >= 0 && value <= MAX_MONTHLY_CREDITS;

/** `{ voiceId, monthlyCredits }` as the page sends it; an empty voice means none is chosen. */
export function normalizeArticleVoice(body) {
  if (!isPlainObject(body)) fail('Body must be a JSON object');
  assertOnlyKeys(body, ['voiceId', 'monthlyCredits'], 'body');
  const voiceId = String(body.voiceId ?? '').trim();
  if (voiceId && !isElevenLabsVoiceId(voiceId)) {
    fail('voiceId must be an ElevenLabs voice id, 20 letters and digits as the voice list shows it');
  }
  const monthlyCredits = body.monthlyCredits ?? DEFAULT_MONTHLY_CREDITS;
  if (!isAllowance(monthlyCredits)) {
    fail(`monthlyCredits must be a whole number from 0 to ${MAX_MONTHLY_CREDITS}`);
  }
  return { voiceId, monthlyCredits };
}

/** The stored choice, with a hand-edited value read as not set. A failed read is thrown. */
export async function readArticleVoice(store) {
  const doc = await store.readDoc('admin_config', ARTICLE_VOICE_CONFIG_ID, ADMIN_CONFIG_PARTITION);
  return {
    voiceId: isElevenLabsVoiceId(doc?.voiceId) ? doc.voiceId : '',
    monthlyCredits: isAllowance(doc?.monthlyCredits) ? doc.monthlyCredits : DEFAULT_MONTHLY_CREDITS,
  };
}
