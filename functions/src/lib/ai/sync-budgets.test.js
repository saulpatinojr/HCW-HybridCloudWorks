/**
 * The synchronous AI routes' time budgets, pinned against the browser's
 * timeouts (frontend/src/lib/api.js) and the edge's ~100 s (router.js
 * header, SYNCHRONOUS CALLS HAVE A TIME BUDGET).
 *
 * WHY A TEST. A budget is only worth anything if it ends before the browser
 * gives up. The server's numbers and the client's live in two packages, so
 * nothing else keeps them in agreement. Raise a budget past the client's
 * timeout, or lower a client timeout under a budget, and this fails naming
 * both.
 *
 * It also guards the list itself, in the same way ai-call-sites.test.js does.
 * An HTTP registration that can reach a model has to appear below, either
 * with its budget or with the reason it has none. A new synchronous route
 * therefore cannot quietly let a slow first provider outlive the browser.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';
import { DRAFT_HTTP_BUDGET_MS } from '../content/draft-from-url.js';
import { RECORDING_DRAFT_HTTP_BUDGET_MS } from '../content/draft-from-recording.js';
import { NEWSLETTER_AI_BUDGET_MS } from '../newsletter/admin-handlers.js';
import { CAPTION_AI_BUDGET_MS } from '../social-caption.js';
import { FORGE_ASSIST_AI_BUDGET_MS, FORGE_ASSIST_HTTP_BUDGET_MS } from '../content/forge-studio.js';
import { AFTER_MODEL_MARGIN_MS, MIN_ATTEMPT_MS } from './time-budget.js';
import { BRAIN_HTTP_BUDGET_MS, BRAIN_AI_BUDGET_MS } from '../brain/assistant.js';
import { SCAN_AI_BUDGET_MS, SCAN_HTTP_BUDGET_MS } from '../doc-vault/scan.js';
import { NOTES_AI_BUDGET_MS, NOTES_HTTP_BUDGET_MS } from '../doc-vault/notes.js';
import { SUGGEST_AI_BUDGET_MS, SUGGEST_HTTP_BUDGET_MS } from '../cms/drafts-suggest.js';
import { ESTIMATE_AI_BUDGET_MS } from '../community-days/estimate.js';
import { COVER_PLAN_BUDGET_MS } from '../cover-style/brief.js';
import { PACK_PLAN_BUDGET_MS } from '../style-packs/plan.js';
import { EXPLAIN_AI_BUDGET_MS } from '../cloud-tools/explain/prompt.js';
import { TELEGRAM_AI_BUDGET_MS } from '../telegram/bot.js';

const API_JS = fileURLToPath(new URL('../../../../frontend/src/lib/api.js', import.meta.url));
const REGISTRATIONS = fileURLToPath(new URL('../../functions/', import.meta.url));

/**
 * Cloudflare ends a proxied request that has not answered in about 100 s
 * (HTTP 524). Every budget must end well before it, whatever the client
 * allows.
 */
const EDGE_TIMEOUT_MS = 100_000;

/** How long Telegram is taken to wait for a webhook's answer. Its documentation gives no figure. */
const TELEGRAM_WAIT_MS = 60_000;

/** The least time left between a budget and the client's timeout for the network and a cold start. */
const MIN_HEADROOM_MS = 5_000;

/**
 * The client's timeout tables, read from its source. The lookup drops any
 * query string, then tries the exact name first (`FUNCTION_TIMEOUT_MS`),
 * then a shape for routes whose name carries an id (`PATTERN_TIMEOUT_MS`),
 * then `DEFAULT_TIMEOUT_MS`. A route in
 * neither table gets the default; `patternMs` says whether an id route is
 * caught by a shape instead.
 */
function clientTimeouts() {
  const source = readFileSync(API_JS, 'utf8');
  const fallback = source.match(/const DEFAULT_TIMEOUT_MS = (\d+);/);
  const table = source.match(/const FUNCTION_TIMEOUT_MS = \{([\s\S]*?)\n\};/);
  const patterns = source.match(/const PATTERN_TIMEOUT_MS = \[([\s\S]*?)\];\n/);
  const lookup =
    source.includes("const [route] = String(fnName).split('?');") &&
    source.includes('if (FUNCTION_TIMEOUT_MS[route]) return FUNCTION_TIMEOUT_MS[route];') &&
    source.includes('PATTERN_TIMEOUT_MS.find(([pattern]) => pattern.test(route));') &&
    source.includes('return matched ? matched[1] : DEFAULT_TIMEOUT_MS;');
  if (!fallback || !table || !patterns || !lookup) {
    throw new Error(
      'frontend/src/lib/api.js no longer declares its timeouts the way this test reads them. Update the parser here; do not change the budgets to make it pass.'
    );
  }
  const byRoute = {};
  for (const [, key, ms] of table[1].matchAll(/^\s*'?([\w/{}.-]+)'?:\s*(\d+),/gm)) {
    byRoute[key] = Number(ms);
  }
  const byPattern = [...patterns[1].matchAll(/\[\/(.+?)\/,\s*(\d+)\]/g)].map(([, src, ms]) => [new RegExp(src), Number(ms)]);
  const patternMs = (route) => byPattern.find(([pattern]) => pattern.test(route))?.[1];
  return { fallback: Number(fallback[1]), byRoute, byPattern, patternMs };
}

const CLIENT = clientTimeouts();

/**
 * Each synchronous route that reaches an NVIDIA-first feature: the budget
 * its handler runs under, the part of it the AI router gets, and the
 * client timeout it must answer inside.
 */
const BUDGETED = [
  { route: 'cms/brain/ask', clientMs: CLIENT.byRoute['cms/brain/ask'], handlerMs: BRAIN_HTTP_BUDGET_MS, aiMs: BRAIN_AI_BUDGET_MS },
  {
    // Reading one stored document for a form: the id is in the name, so the
    // browser's wait comes from a pattern (frontend lib/api.js).
    route: 'cms/doc-vault/{id}/scan',
    clientMs: CLIENT.patternMs('cms/doc-vault/sample-id/scan'),
    handlerMs: SCAN_HTTP_BUDGET_MS,
    aiMs: SCAN_AI_BUDGET_MS,
  },
  {
    // Writing notes about one stored file: the same shape as the scan.
    route: 'cms/doc-vault/{id}/notes',
    clientMs: CLIENT.patternMs('cms/doc-vault/sample-id/notes'),
    handlerMs: NOTES_HTTP_BUDGET_MS,
    aiMs: NOTES_AI_BUDGET_MS,
  },
  {
    route: 'generateArticleDraft',
    clientMs: CLIENT.byRoute.generateArticleDraft,
    handlerMs: DRAFT_HTTP_BUDGET_MS,
    aiMs: DRAFT_HTTP_BUDGET_MS - AFTER_MODEL_MARGIN_MS,
  },
  {
    route: 'createContentFromRecording',
    clientMs: CLIENT.byRoute.createContentFromRecording,
    handlerMs: RECORDING_DRAFT_HTTP_BUDGET_MS,
    aiMs: RECORDING_DRAFT_HTTP_BUDGET_MS - AFTER_MODEL_MARGIN_MS,
  },
  {
    // cms/newsletters/{id}/intro and /subjects: the id is in the name.
    route: 'regenerateNewsletterIntro, suggestNewsletterSubjects',
    clientMs: CLIENT.fallback,
    handlerMs: NEWSLETTER_AI_BUDGET_MS,
    aiMs: NEWSLETTER_AI_BUDGET_MS,
  },
  {
    route: 'generateSocialCaption',
    clientMs: CLIENT.byRoute.generateSocialCaption ?? CLIENT.fallback,
    handlerMs: CAPTION_AI_BUDGET_MS,
    aiMs: CAPTION_AI_BUDGET_MS,
  },
  {
    // cms/community-days/events/{eventId}/estimate (#1823): the id is in the
    // name, so only the client's default can apply.
    route: 'cmsCommunityDaysEstimate',
    clientMs: CLIENT.fallback,
    handlerMs: ESTIMATE_AI_BUDGET_MS,
    aiMs: ESTIMATE_AI_BUDGET_MS,
  },
  {
    // The AI button beside Title and Subtitle on Drafts.
    route: 'cms/drafts/suggest',
    clientMs: CLIENT.byRoute['cms/drafts/suggest'],
    handlerMs: SUGGEST_HTTP_BUDGET_MS,
    aiMs: SUGGEST_AI_BUDGET_MS,
  },
  {
    // Forge Studio's AI actions over the draft text (ADR 0033).
    route: 'cms/forge/assist',
    clientMs: CLIENT.byRoute['cms/forge/assist'],
    handlerMs: FORGE_ASSIST_HTTP_BUDGET_MS,
    aiMs: FORGE_ASSIST_AI_BUDGET_MS,
  },
  {
    // The public page's own fetch sets no limit (lib/publicApiCloudTools.js), so the edge is the client.
    route: 'public/cloud-tools/explain',
    clientMs: EDGE_TIMEOUT_MS,
    handlerMs: EXPLAIN_AI_BUDGET_MS,
    aiMs: EXPLAIN_AI_BUDGET_MS,
  },
  {
    // Telegram, which repeats an update it had no answer to. The handler also sends the reply (15 s at most).
    route: 'telegram/webhook',
    clientMs: TELEGRAM_WAIT_MS,
    handlerMs: TELEGRAM_AI_BUDGET_MS + 15_000,
    aiMs: TELEGRAM_AI_BUDGET_MS,
  },
  // A cover made while the page waits: the plan (at most its budget), then the picture, which usually takes a few
  // seconds and is given 30 s here. The picture has no limit of its own on the server.
  ...['generateReviewHeroImage', 'generatePreviewImages', 'cms/image-prompts/sample'].map((route) => ({
    route,
    clientMs: CLIENT.byRoute[route] ?? CLIENT.fallback,
    // A style pack's plan may take longer, and no image model follows it.
    handlerMs: Math.max(COVER_PLAN_BUDGET_MS, PACK_PLAN_BUDGET_MS) + 30_000,
    aiMs: Math.max(COVER_PLAN_BUDGET_MS, PACK_PLAN_BUDGET_MS),
  })),
];

/**
 * Every HTTP registration that can reach a model, with the budget it runs
 * under or the reason it has none.
 */
const HTTP_ROUTES_THAT_REACH_A_MODEL = Object.freeze({
  'brain-http.js': 'budget: 85 s total, at most 80 s for the private Foundry assistant; 95 s browser timeout.',
  'doc-vault-http.js': 'budget: SCAN_HTTP_BUDGET_MS (50 s), at most SCAN_AI_BUDGET_MS (45 s) for the model; 60 s browser timeout. Only the scan and the notes routes reach a model; notes has the same three numbers (NOTES_HTTP_BUDGET_MS, NOTES_AI_BUDGET_MS).',
  'generate-article-draft-http.js': 'budget: DRAFT_HTTP_BUDGET_MS',
  'recording-content-http.js': 'budget: RECORDING_DRAFT_HTTP_BUDGET_MS',
  'newsletter-admin-http.js': 'budget: NEWSLETTER_AI_BUDGET_MS',
  'social-caption-http.js': 'budget: CAPTION_AI_BUDGET_MS',
  'community-days-http.js': 'budget: ESTIMATE_AI_BUDGET_MS (the estimate route; the other four reach no model)',
  'drafts-http.js': 'budget: SUGGEST_HTTP_BUDGET_MS (cms/drafts/suggest; the other routes reach no model)',
  'forge-config-http.js':
    'budget: FORGE_ASSIST_HTTP_BUDGET_MS (cms/forge/assist; the two config RPCs reach no model)',
  'ai-proxy-http.js':
    'none: the portal Test and Playground call one named provider through callProvider, with no failover; the Test caps itself (proxy.js)',
  'cloud-tools-http.js':
    'budget: EXPLAIN_AI_BUDGET_MS',
  'telegram-http.js':
    'budget: TELEGRAM_AI_BUDGET_MS',
  'manual-images-http.js':
    'budget: COVER_PLAN_BUDGET_MS for the cover plan, PACK_PLAN_BUDGET_MS for one in a style pack; without an answer in time the cover is made from the title alone. The queueing and curated routes reach no text model.',
});

/** Does this registration file reach one of the router's model calls? */
function reachesAModel(text) {
  return (
    /import \* as ai from '\.\.\/lib\/ai\/router\.js'/.test(text) ||
    /import\('\.\.\/lib\/ai\/router\.js'\)/.test(text) ||
    /import \{[^}]*\b(?:generateTextResponse|generateJsonResponse|generateGroundedJsonResponse|callProvider)\b[^}]*\} from '\.\.\/lib\/ai\/router\.js'/.test(
      text
    )
  );
}

describe('synchronous AI routes answer before the browser and the edge give up', () => {
  it('reads the client timeouts it pins against', () => {
    // A parser that matched nothing would make every comparison below vacuous.
    expect(CLIENT.fallback).toBeGreaterThan(0);
    expect(CLIENT.byRoute.generateArticleDraft).toBeGreaterThan(0);
    expect(CLIENT.byRoute.createContentFromRecording).toBeGreaterThan(0);
    // The newsletter routes carry an id, so only the default can apply: no
    // exact entry, and no id shape that catches them.
    expect(Object.keys(CLIENT.byRoute).filter((key) => key.startsWith('cms/newsletters'))).toEqual(
      []
    );
    expect(CLIENT.byPattern.length).toBeGreaterThan(0);
    expect(CLIENT.patternMs('cms/newsletters/sample-id/intro')).toBeUndefined();
    expect(CLIENT.patternMs('cms/newsletters/sample-id/subjects')).toBeUndefined();
  });

  it.each(BUDGETED)(
    '$route: the handler answers inside the client timeout and the edge',
    (entry) => {
      const where = `${entry.route}: handler ${entry.handlerMs} ms, client ${entry.clientMs} ms`;
      expect(entry.clientMs - entry.handlerMs, where).toBeGreaterThanOrEqual(MIN_HEADROOM_MS);
      expect(EDGE_TIMEOUT_MS - entry.handlerMs, where).toBeGreaterThanOrEqual(MIN_HEADROOM_MS);
    }
  );

  it.each(BUDGETED)('$route: the AI budget leaves room for a failover at all', (entry) => {
    // The reserve is half the budget, or a quarter and never less than MIN_ATTEMPT_MS when Claude
    // leads a long text, so a second provider needs 2 x MIN_ATTEMPT_MS either way.
    expect(entry.aiMs, entry.route).toBeLessThanOrEqual(entry.handlerMs);
    expect(entry.aiMs, entry.route).toBeGreaterThanOrEqual(2 * MIN_ATTEMPT_MS);
  });

  it('every HTTP registration that can reach a model is listed, with its budget or its reason', () => {
    const found = readdirSync(REGISTRATIONS)
      .filter((file) => file.endsWith('.js') && !file.endsWith('.test.js'))
      .filter((file) => {
        const text = readFileSync(join(REGISTRATIONS, file), 'utf8');
        return reachesAModel(text) && /\bhttpRoute(?:ByMethod)?\(/.test(text);
      })
      .sort();
    expect(
      found,
      'A synchronous route that reaches a model must be budgeted (router.js header) or listed here with the reason it is not.'
    ).toEqual(Object.keys(HTTP_ROUTES_THAT_REACH_A_MODEL).sort());
  });
});
