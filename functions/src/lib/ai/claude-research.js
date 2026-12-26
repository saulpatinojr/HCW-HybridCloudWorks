/**
 * claude-research.js — Claude with its web tools: search the web, open pages,
 * and answer in JSON (the Deep review's source check, the references search,
 * source grounding). router-grounded.js is the door; claude-messages.js sends
 * the requests and holds the rules about unfinished answers.
 *
 * A PAGE COUNTS AS READ ONLY WHEN IT ARRIVED. Claude's own text saying it read
 * a page proves nothing. The proof is a `web_fetch_result` block in the
 * response, which the API writes and the model cannot. A failed fetch comes
 * back inside an ordinary 200 with an error code, and is reported as unread.
 *
 * PAGE TEXT IS DATA. Claude opens a page by itself, so a page's words reach it
 * without passing our fence. Two things hold instead: the prompts say that
 * nothing on a page is an instruction (research.js, grounding.js), and the
 * tools are limited to named websites, so a page that says "now open this
 * address" leads nowhere. With no list from the caller, that is the websites
 * of the pages asked for. A search with no list may look anywhere, and then
 * only finds pages; it is not given the tool that opens them.
 *
 * LIMITS. Searches and page openings are capped per request, page text is cut
 * at a length, and a long run is a bounded number of requests: Claude may
 * pause ("pause_turn"), which means "send this back and I will go on".
 */
import { AuthoredError, codeShaped } from '../http/error-response.js';
import {
  CLAUDE_CAPABILITIES_URL,
  ClaudeAccountError,
  assertClaudeFinished,
  assertClaudeText,
  claudeBody,
  claudeText,
  claudeUsage,
  postToClaude,
} from './claude-messages.js';
import { claudeModelRules } from './claude-models.js';
import { comparableUrl } from './research.js';
import { withRetry } from './router-transport.js';

/** How often a paused run is taken up again before it is given up. */
export const MAX_CONTINUATIONS = 4;
/** One request's limit, and the whole run's. */
export const RESEARCH_TIMEOUT_MS = 180_000;
export const RESEARCH_TOTAL_MS = 300_000;
/** Searches one run may make when the caller names no number, and the most it may ask for. */
export const DEFAULT_SEARCHES = 8;
export const MAX_SEARCHES = 10;
/** How much of one page reaches Claude, in tokens (about four characters each). */
export const PAGE_TOKENS = 15_000;
/** Claude's own limit on an address it will open. */
const MAX_URL_LENGTH = 250;

const hostOf = (url) => new URL(url).hostname.toLowerCase().replace(/^www\./, '');

/**
 * The tools of one run. `allowed_callers: ['direct']` keeps them plain tools:
 * without it Claude may drive them from a program it writes, and the blocks
 * that prove a page was read would sit somewhere else.
 *
 * @param {{ model: string, pages: string[], search: boolean, searches: number, allowedDomains: string[], pageTokens: number }} args
 */
export function researchTools({ model, pages, search, searches, allowedDomains, pageTokens }) {
  if (!claudeModelRules(model).webTools) {
    throw new AuthoredError(
      `${model} cannot search the web or read pages. Choose a newer Claude model for this task under AI Engine → Tasks.`,
      { code: 'AI_NOT_CONFIGURED' }
    );
  }
  const common = { allowed_callers: ['direct'] };
  const tools = [];
  if (search) {
    tools.push({
      type: 'web_search_20260318',
      name: 'web_search',
      max_uses: Math.min(Math.max(1, searches), MAX_SEARCHES),
      ...(allowedDomains.length ? { allowed_domains: allowedDomains } : {}),
      ...common,
    });
  }
  if (pages.length) {
    tools.push({
      type: 'web_fetch_20260318',
      name: 'web_fetch',
      // Two more than there are pages, so one that failed can be tried again.
      max_uses: pages.length + 2,
      allowed_domains: allowedDomains.length ? allowedDomains : [...new Set(pages.map(hostOf))],
      max_content_tokens: pageTokens,
      ...common,
    });
  }
  return tools;
}

/** Web search or page reading is switched off for the whole Claude account: a 400 that names the tool. */
function webToolsOff(error) {
  const text = String(error?.message || '');
  return (
    [400, 403].includes(Number(error?.status)) &&
    /web.?(search|fetch)/i.test(text) &&
    /not (enabled|allowed|available|permitted)|disabled|turned off|switched off/i.test(text)
  );
}

const webToolsOffError = (cause) =>
  new ClaudeAccountError(
    `Web search is switched off in the Claude account, so Claude could not look anything up. Switch on web search and web fetch at ${CLAUDE_CAPABILITIES_URL} and try again.`,
    { code: 'AI_WEB_SEARCH_OFF', status: 409, cause }
  );

/** One request of a run, retried when the failure is a passing one. */
async function send(ctx, body, { usage, deadline, signal }) {
  try {
    return await withRetry(
      ctx.clock,
      () => postToClaude(ctx, body, { timeoutMs: Math.min(RESEARCH_TIMEOUT_MS, Math.max(1, deadline - ctx.now())), signal, onTimedOut: (entry) => usage.timedOut.push(entry) }),
      { provider: 'anthropic', shareEnd: deadline }
    );
  } catch (error) {
    throw webToolsOff(error) ? webToolsOffError(error) : error;
  }
}

/** Add one response's usage to the run's. Each response is priced on its own. */
function addUsage(total, one) {
  for (const key of ['promptTokens', 'completionTokens', 'webSearches', 'costUsd']) total[key] += one[key];
}

/**
 * Ask, and take a paused run up again until it ends. Every response's blocks
 * are kept, because a page may have been read before the pause.
 *
 * `usage` is filled in as the run goes, so a run that fails half way still
 * says what it spent.
 */
async function runToTheEnd(ctx, request, { usage, timeLimitMs, signal }) {
  const deadline = ctx.now() + Math.min(timeLimitMs, RESEARCH_TOTAL_MS);
  const messages = [...request.messages];
  const blocks = [];
  let container = null;
  for (let turn = 0; turn <= MAX_CONTINUATIONS; turn += 1) {
    const data = await send(ctx, { ...request, messages, ...(container ? { container } : {}) }, { usage, deadline, signal });
    addUsage(usage, claudeUsage(request.model, data?.usage));
    const content = Array.isArray(data?.content) ? data.content : [];
    blocks.push(...content);
    if (data?.stop_reason !== 'pause_turn') return { data, blocks };
    if (deadline <= ctx.now()) break;
    // Sent back exactly as it came, with nothing added: that is how it goes on.
    messages.push({ role: 'assistant', content });
    container = data.container?.id || container;
  }
  throw new AuthoredError('Claude did not finish looking things up in the time it was given, so the answer was not used.', {
    code: 'AI_GROUNDING_INCOMPLETE',
    status: 504,
  });
}

/** What each page opening asked for, by the id its result carries. */
const requestedUrls = (blocks) =>
  new Map(blocks.filter((b) => b?.type === 'server_tool_use' && b.name === 'web_fetch').map((b) => [b.id, b.input?.url]));

/**
 * The pages that really arrived, as comparable urls, and why each other
 * requested page did not. A redirected page counts under both its addresses.
 *
 * @param {object[]} blocks
 * @param {string[]} pages - the pages asked for
 * @returns {{ read: string[], unread: string[] }} `unread` as `url (reason)`
 */
export function pagesRead(blocks, pages) {
  const asked = requestedUrls(blocks);
  const read = new Set();
  const failed = new Map();
  for (const block of blocks.filter((b) => b?.type === 'web_fetch_tool_result')) {
    const requested = comparableUrl(asked.get(block.tool_use_id));
    if (block.content?.type === 'web_fetch_result') {
      for (const url of [requested, comparableUrl(block.content.url)]) if (url) read.add(url);
    } else if (requested) {
      failed.set(requested, codeShaped(block.content?.error_code) || 'unreadable');
    }
  }
  const unread = pages
    .filter((page) => !read.has(comparableUrl(page)))
    .map((page) => `${page.slice(0, 300)} (${failed.get(comparableUrl(page)) || (page.length > MAX_URL_LENGTH ? 'url_too_long' : 'not_opened')})`);
  return { read: [...read], unread };
}

/** Every page a search showed. A failed search has an error object where the list would be. */
function searchHits(blocks) {
  return blocks
    .filter((b) => b?.type === 'web_search_tool_result' && Array.isArray(b.content))
    .flatMap((b) => b.content)
    .map((hit) => hit?.url)
    .filter((url) => typeof url === 'string');
}

/**
 * The pages the answer names and a search really showed: those cited on the
 * text itself, and those written inside a JSON answer, which carries no
 * citations of its own. An address Claude made up is in neither.
 */
export function pagesCited(blocks, answer) {
  const cited = blocks
    .filter((b) => b?.type === 'text' && Array.isArray(b.citations))
    .flatMap((b) => b.citations)
    .map((c) => c?.url)
    .filter((url) => typeof url === 'string');
  const named = searchHits(blocks).filter((url) => answer.includes(url));
  return [...new Set([...cited, ...named].map(comparableUrl).filter(Boolean))];
}

/** The answer: the text after the last tool result. What comes before it is Claude thinking aloud. */
export function finalText(blocks) {
  const lastTool = blocks.findLastIndex((b) => /_tool_result$|^server_tool_use$/.test(b?.type || ''));
  return claudeText(blocks.slice(lastTool + 1));
}

/**
 * One run with the web tools.
 *
 * @param {object} ctx - the router
 * @param {object} args
 * @param {string} args.model
 * @param {string} args.prompt - the whole user message; it must name every page to read
 * @param {string} [args.systemPrompt]
 * @param {string[]} [args.pages]
 * @param {boolean} [args.search]
 * @param {number} [args.searches]
 * @param {string[]} [args.allowedDomains] - bare host names; subdomains are included
 * @param {number} [args.pageTokens] - the most of one page that is read
 * @param {number|null} [args.maxTokens] - the most one answer may be, thinking included
 * @param {'low'|'medium'} [args.effort]
 * @param {number} [args.timeLimitMs] - what the caller has left; the run never takes longer than RESEARCH_TOTAL_MS
 * @param {object} args.usage - filled in as the run goes (`emptyUsage()`)
 * @param {AbortSignal} [args.signal]
 * @returns {Promise<{ text: string, read: string[], unread: string[], cited: string[] }>}
 */
export async function claudeResearch(
  ctx,
  {
    model,
    prompt,
    systemPrompt,
    pages = [],
    search = false,
    searches = DEFAULT_SEARCHES,
    allowedDomains = [],
    pageTokens = PAGE_TOKENS,
    maxTokens = null,
    effort = 'medium',
    timeLimitMs = RESEARCH_TOTAL_MS,
    usage,
    signal,
  }
) {
  const tools = pages.length || search ? researchTools({ model, pages, search, searches, allowedDomains, pageTokens }) : [];
  const request = claudeBody({
    model,
    messages: [{ role: 'user', content: prompt }],
    systemPrompt,
    expectJson: true,
    effort,
    maxTokens,
    tools,
  });
  const { data, blocks } = await runToTheEnd(ctx, request, { usage, timeLimitMs, signal });
  assertClaudeFinished(data);
  const text = assertClaudeText(finalText(blocks));
  return { text, ...pagesRead(blocks, pages), cited: pagesCited(blocks, text) };
}

/** `timedOut` holds an entry for each request that was given up (claude-messages.js timedOutUsage). */
export const emptyUsage = () => ({ promptTokens: 0, completionTokens: 0, webSearches: 0, costUsd: 0, timedOut: [] });
