/**
 * budget.js — the two monthly limits on the interview jobs (ADR 0040 D3,
 * #1565; ADR 0055). Both count a calendar month (UTC) from the `ai_usage`
 * ledger.
 *
 * Dollars, `INTERVIEW_TRANSCRIPTION_MONTHLY_USD` (default 10): what the
 * interviews spend on models with a known price. Today that is the drafting
 * passes (`ai:interviewDrafting`), plus the transcriptions Gemini made
 * before Plaud took over. A job checks the month's figure plus the next
 * request's estimate before the request is sent, and refuses with
 * BUDGET_EXCEEDED when it would cross the line.
 *
 * Minutes, `INTERVIEW_TRANSCRIPTION_MONTHLY_MINUTES` (default 1,500, which
 * is 25 hours): how much audio may go to Plaud. Plaud gives an allowance of
 * free hours and has not published a price for what follows, so a dollar
 * figure here would be a guess. The minutes are what the owner can compare
 * with Plaud's own usage page, and they stop a mistake (the same recording
 * sent again and again) from using the allowance up. Sending a recording
 * counts it, whether or not a transcript comes back; asking about one
 * already sent does not.
 */
import { USAGE_CONTAINER, featureSource, totalCostUsd } from '../ai/usage.js';
import { readSetting } from '../http/read-setting.js';
import { JobFailedError } from '../jobs.js';

export const CEILING_SETTING = 'INTERVIEW_TRANSCRIPTION_MONTHLY_USD';
export const CEILING_DEFAULT_USD = 10;

export const MINUTES_SETTING = 'INTERVIEW_TRANSCRIPTION_MONTHLY_MINUTES';
export const MINUTES_DEFAULT = 1500;

/** The tasks the ceiling covers, by their usage source. */
export const CEILING_SOURCES = Object.freeze([featureSource('recordingTranscript'), featureSource('interviewDrafting')]);

/** The monthly ceiling in USD: the setting when it is a positive number, else the default. */
export function monthlyCeilingUsd(env = process.env) {
  const value = Number(readSetting(env, CEILING_SETTING));
  return Number.isFinite(value) && value > 0 ? value : CEILING_DEFAULT_USD;
}

/** The monthly limit on audio sent to Plaud, in minutes: the setting when it is a positive number, else the default. */
export function monthlyMinutesLimit(env = process.env) {
  const value = Number(readSetting(env, MINUTES_SETTING));
  return Number.isFinite(value) && value > 0 ? value : MINUTES_DEFAULT;
}

/** The first moment of this month (UTC), as the ledger writes times. */
function monthStart(now) {
  const start = new Date(now());
  start.setUTCDate(1);
  start.setUTCHours(0, 0, 0, 0);
  return start.toISOString();
}

/** The minutes of interview audio sent for transcription this month. */
export async function monthTranscriptionMinutes({ store, now = () => new Date() }) {
  const since = monthStart(now);
  const rows = await store.queryDocs(
    USAGE_CONTAINER,
    'SELECT c.audioSeconds FROM c WHERE c.source = @transcribe AND c.timestamp >= @since AND IS_NUMBER(c.audioSeconds)',
    [
      { name: '@transcribe', value: CEILING_SOURCES[0] },
      { name: '@since', value: since },
    ]
  );
  const seconds = rows.reduce((sum, row) => sum + (Number(row?.audioSeconds) || 0), 0);
  return { since, minutes: Math.ceil(seconds / 60) };
}

/** Refuse a recording that would take the month over its minutes. */
export async function assertMinutesLeft({ store, env, now, audioSeconds }) {
  const limit = monthlyMinutesLimit(env);
  const { since, minutes } = await monthTranscriptionMinutes({ store, now });
  const needed = Math.ceil(audioSeconds / 60);
  if (minutes + needed <= limit) return;
  throw new JobFailedError(
    `Transcription paused: ${minutes} of the ${limit} minutes a month are used since ${since.slice(0, 10)}, and this recording needs about ${needed}. Raise ${MINUTES_SETTING}, wait for the first of the month, or use a transcript you already have.`,
    { code: 'BUDGET_EXCEEDED', status: 429 }
  );
}

/** The month's spend on the interview tasks, from `ai_usage`, since the first of the month (UTC). */
export async function monthInterviewSpend({ store, now = () => new Date() }) {
  const since = monthStart(now);
  const rows = await store.queryDocs(
    USAGE_CONTAINER,
    'SELECT c.estimatedCostUsd FROM c WHERE c.source IN (@transcribe, @draft) AND c.timestamp >= @since',
    [
      { name: '@transcribe', value: CEILING_SOURCES[0] },
      { name: '@draft', value: CEILING_SOURCES[1] },
      { name: '@since', value: since },
    ]
  );
  return { since, costUsd: totalCostUsd(rows) };
}

/**
 * The refusal when a request would cross the ceiling: the figures in the
 * sentence are the month's and the job's, rounded, never a document's
 * content.
 */
export function budgetExceeded({ what, usedUsd, ceiling, since, costUsd }) {
  return new JobFailedError(
    `${what} paused: $${usedUsd.toFixed(2)} of the $${ceiling} monthly interview ceiling is used since ${since.slice(0, 10)}, and this request would cost about $${costUsd.toFixed(2)}. Raise ${CEILING_SETTING} or wait for the first of the month.`,
    { code: 'BUDGET_EXCEEDED', status: 429 }
  );
}
