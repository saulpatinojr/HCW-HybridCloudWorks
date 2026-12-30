/**
 * router-grounded.js — the router's calls that read the web (router.js): a
 * JSON answer grounded on pages the owner chose, and a researched answer that
 * may search. Claude serves both (claude-research.js). Also recordCallUsage,
 * the one place every model call is recorded in `ai_usage`, which this path
 * and router.js share.
 */
import { AuthoredError } from '../http/error-response.js';
import { featureSource, recordAiUsage } from './usage.js';
import { isPriced } from './model-tables.js';
import {
  buildGroundedPrompt,
  groundingUnavailable,
  validateGroundingSources,
  validateTranscripts,
  videoNeedsTranscript,
} from './grounding.js';
import { buildResearchPrompt, validateResearchPages } from './research.js';
import { AiNotConfiguredError, getCostEstimate, parseJsonWithFallbacks } from './router-base.js';
import { chainDetails, keyedProviders } from './router-chain.js';
import { logUsage, modelFor, recordClaudeUsage } from './router-callers.js';
import { claudeResearch, emptyUsage } from './claude-research.js';
import { withGuidelines } from '../writing-guidelines/prompt.js';

/**
 * Every call that reaches a model is recorded in `ai_usage` HERE, once
 * (ADR 0033: "every call site records usage"). Until this, five of fourteen
 * call sites wrote a row and the rest spent invisibly. The row's `source`
 * is the feature (`ai:<feature>`), and its id travels back on the caller's
 * `usageOut` entry as `recordedRowId`, so a caller that re-records the same
 * entry with a more specific source (Listen & Learn, the podcast) UPSERTS
 * the same row instead of adding a second one. With no store (unit tests)
 * nothing is written and the entries still reach the caller.
 */
export async function recordCallUsage(ctx, entries, feature) {
  const { store } = ctx;
  if (!store?.upsertDoc) return entries;
  const recorded = [];
  for (const entry of entries) {
    const row = await recordAiUsage(
      { store, ai: { getCostEstimate, isPriced } },
      { ...entry, source: featureSource(feature) }
    );
    recorded.push(row ? { ...entry, recordedRowId: row.id } : entry);
  }
  return recorded;
}

/** The pages the owner chose are the whole of the material, so more of each one is read than in a check. */
const SOURCE_PAGE_TOKENS = 30_000;

/**
 * Ground a JSON generation on the owner's web pages, and on the text of
 * videos handed over as transcripts.
 *
 * Claude only, and no failover: the next provider cannot open a page and
 * would answer from memory. The chain is resolved exactly as for every other
 * call, and then Claude has to be in it; anything else is
 * `AiNotConfiguredError` with the reason, before a byte is sent. A page that
 * could not be opened fails the call, because the answer would be grounded on
 * less than it claims.
 *
 * A YouTube address is refused here unless its transcript came with the call
 * (same url in `transcripts`): Claude cannot watch a video.
 *
 * @param {object} params
 * @param {string} params.prompt
 * @param {Array<{kind: 'page'|'video', url: string}>} [params.sources]
 * @param {Array<{url: string, text: string}>} [params.transcripts] Text the
 *   caller already has (a video's words). It goes into the prompt inside the
 *   fence, as material and never as instructions. With transcripts alone no
 *   web tool is used.
 * @param {string} [params.systemPrompt]
 * @param {string} [params.purpose]       Model table purpose; `analysis` by default.
 * @param {string|null} [params.model]    Explicit model; wins over the task's.
 * @param {Array|null} [params.usageOut]  Receives one usage row, provider `anthropic`.
 * @param {string|null} [params.feature]  A key of AI_FEATURES.
 * @param {AbortSignal} [params.signal]
 */
export async function generateGroundedJson(
  ctx,
  {
    prompt = '',
    sources = [],
    transcripts = [],
    systemPrompt = '',
    purpose = 'analysis',
    model = null,
    usageOut = null,
    feature = null,
    signal = null,
  } = {}
) {
  // The checks first: a bad list must not cost a configuration read.
  const texts = validateTranscripts(transcripts);
  const { pages, videos } =
    texts.length && !sources?.length ? { pages: [], videos: [] } : validateGroundingSources(sources);
  if (videos.some((url) => !texts.some((entry) => entry.url === url))) throw videoNeedsTranscript();

  const answer = await researched(ctx, {
    prompt: buildGroundedPrompt({ prompt, pages, transcripts: texts }),
    pages,
    pageTokens: SOURCE_PAGE_TOKENS,
    systemPrompt,
    purpose,
    model,
    usageOut,
    feature,
    signal,
  });
  assertAllRead(answer.unread);
  return parseJsonWithFallbacks(answer.text);
}

/**
 * A researched JSON answer (the Deep review's source check): Claude may search
 * and may read the pages given, and the answer comes back WITH the list of
 * pages that really arrived and the pages it cites, so the caller can refuse a
 * verdict that cites a page nobody read. Unlike generateGroundedJson, an
 * unread page does not throw the answer away: it is reported in `unread`.
 *
 * @param {object} params
 * @param {string} params.prompt
 * @param {string[]} [params.pages]           Pages to read, at most 20.
 * @param {boolean} [params.search]           Let Claude search the web ($10 per 1,000 searches).
 * @param {number} [params.searches]          The most searches it may make: 8 when not said, 10 at most.
 * @param {string[]} [params.allowedDomains]  The only websites searched and opened, as bare
 *   host names (their subdomains count too). Left out, a search may look anywhere, and
 *   pages are opened only on the websites of `pages`.
 * @param {number} [params.pageTokens]        The most of one page that is read, in tokens (15,000).
 * @param {number} [params.maxTokens]         The most the answer may be, thinking included.
 * @param {'low'|'medium'} [params.effort]    How hard Claude thinks; `medium` when not said.
 * @param {number} [params.timeLimitMs]       What the caller's job has left. Five minutes at most.
 * @param {string} [params.systemPrompt]
 * @param {string} [params.purpose]
 * @param {string|null} [params.model]
 * @param {Array|null} [params.usageOut]
 * @param {string|null} [params.feature]
 * @param {AbortSignal} [params.signal]
 * @returns {Promise<{ json: any, read: string[], unread: string[], cited: string[], model: string }>}
 */
export async function generateResearchedJson(
  ctx,
  {
    prompt = '',
    pages = [],
    search = false,
    searches,
    allowedDomains,
    pageTokens,
    maxTokens,
    effort,
    timeLimitMs,
    systemPrompt = '',
    purpose = 'analysis',
    model = null,
    usageOut = null,
    feature = null,
    signal = null,
  } = {}
) {
  const list = validateResearchPages(pages, { search });
  const answer = await researched(ctx, {
    prompt: buildResearchPrompt({ prompt, pages: list, search }),
    pages: list,
    search,
    searches,
    allowedDomains,
    pageTokens,
    maxTokens,
    effort,
    timeLimitMs,
    systemPrompt,
    purpose,
    model,
    usageOut,
    feature,
    signal,
  });
  return {
    json: jsonOf(answer.text),
    read: answer.read,
    unread: answer.unread,
    cited: answer.cited,
    model: answer.model,
  };
}

/**
 * The answer as JSON. Text that is none has a code of its own, so a caller can
 * tell it from an outage and ask once more. The parser's own error is left out:
 * it can quote the answer.
 */
function jsonOf(text) {
  try {
    return parseJsonWithFallbacks(text);
  } catch {
    throw new AuthoredError('Claude did not answer in the shape it was asked for, so the answer was not used.', {
      code: 'AI_ANSWER_NOT_JSON',
      status: 502,
    });
  }
}

/** What both calls share: Claude's place in the chain, the run, its usage row and the key verdict. */
async function researched(ctx, { purpose, model, usageOut, feature, ...run }) {
  const { chain, disabled, pinned } = await chainDetails(ctx, feature);
  const claude = chain.find((entry) => entry.provider === 'anthropic');
  if (!claude) {
    throw new AiNotConfiguredError(groundingUnavailable({ available: keyedProviders(ctx), disabled, pinned }));
  }
  const selectedModel = model || claude.model || modelFor(ctx, 'anthropic', purpose);
  const usage = emptyUsage();
  const spend = { selectedModel, usage, selection: model ? 'explicit' : claude.selection, feature, purpose, usageOut };
  try {
    const systemPrompt = await withGuidelines(ctx.guidelines, feature, run.systemPrompt);
    const answer = await claudeResearch(ctx, { ...run, systemPrompt, model: selectedModel, usage });
    await ctx.reportKeyVerdict('anthropic', { ok: true });
    await keepResearchUsage(ctx, spend);
    return { ...answer, model: selectedModel };
  } catch (error) {
    // 401/403 only, the rule of callWithFailover: nothing else says the key is bad.
    const status = Number(error?.status);
    if ([401, 403].includes(status)) await ctx.reportKeyVerdict('anthropic', { ok: false, status });
    await keepResearchUsage(ctx, spend);
    throw error;
  }
}

/** One usage row for the run, searches included, also when it failed after spending; and one for each request that was given up. */
async function keepResearchUsage(ctx, { selectedModel, usage, selection, feature, purpose, usageOut }) {
  const entries = [...usage.timedOut];
  const spent = usage.promptTokens || usage.completionTokens;
  if (spent) recordClaudeUsage(entries, selectedModel, { ...usage, costUsd: parseFloat(usage.costUsd.toFixed(8)) });
  if (!entries.length) return;
  const recorded = await recordCallUsage(
    ctx,
    entries.map((entry) => ({ ...entry, selection })),
    feature
  );
  if (Array.isArray(usageOut)) usageOut.push(...recorded);
  if (spent) logUsage(ctx, 'anthropic', usage, selectedModel, purpose);
}

/**
 * A grounded generation that was not used because a source could not be read,
 * in this module's sentence: the addresses the owner chose, and Claude's error
 * code for each. Authored (#945), so the episode and the job store it as written.
 */
export class GroundingIncompleteError extends AuthoredError {}

function assertAllRead(unread) {
  if (!unread.length) return;
  throw new GroundingIncompleteError(
    `Claude could not read ${unread.length === 1 ? 'a source' : `${unread.length} sources`} — ${unread.join(', ')}. The generation was not used, because it would be grounded on less than it claims.`,
    { code: 'AI_GROUNDING_INCOMPLETE' }
  );
}
