/**
 * usage.js — the credits articles have used this month, from the site's own
 * usage rows (ai/usage.js), so the monthly allowance counts what was really
 * billed, a failed reading's paid part included.
 */
import { USAGE_CONTAINER, USAGE_SOURCES, featureSource, recordAiUsage } from '../ai/usage.js';
import { ARTICLE_VOICE_TASK } from './model.js';

/** @returns {Promise<number>} credits used since the first of the month (UTC); throws when unreadable */
export async function creditsUsedThisMonth(store, now) {
  const since = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
  const rows = await store.queryDocs(
    USAGE_CONTAINER,
    'SELECT c.completionTokens FROM c WHERE c.product = @product AND c.timestamp >= @since',
    [
      { name: '@product', value: USAGE_SOURCES.articleAudio },
      { name: '@since', value: since },
    ]
  );
  return (rows ?? []).reduce((sum, row) => sum + (Number(row?.completionTokens) || 0), 0);
}

/** One usage row for a reading, whole or part. */
export const recordReading = (deps, { model, billedCharacters, billedEstimated }) =>
  recordAiUsage(deps, {
    provider: 'elevenlabs',
    model,
    promptTokens: 0,
    completionTokens: billedCharacters,
    estimatedTokens: billedEstimated === true,
    source: featureSource(ARTICLE_VOICE_TASK),
    product: USAGE_SOURCES.articleAudio,
  });
