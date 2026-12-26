/**
 * The calls that read the web (router-grounded.js, claude-research.js): what
 * is sent to Claude, that a page counts as read only when it arrived, that a
 * run is bounded, and what is refused.
 */
import { describe, it, expect, vi } from 'vitest';
import { createAiRouter } from './router.js';
import { MAX_CONTINUATIONS, finalText, pagesCited, pagesRead, researchTools } from './claude-research.js';
import { buildResearchPrompt, comparableUrl, validateResearchPages } from './research.js';

const ok = (body) => ({ ok: true, status: 200, text: async () => JSON.stringify(body) });
const fail = (status, message = 'x') => ({ ok: false, status, text: async () => JSON.stringify({ error: { message } }) });
const quiet = { warn: vi.fn() };
const keys = { ANTHROPIC_API_KEY: 'a', OPENAI_API_KEY: 'o', GEMINI_API_KEY: 'g' };
const A = 'https://learn.microsoft.com/a';
const B = 'https://learn.microsoft.com/b';

const text = (value, extra = {}) => ({ type: 'text', text: value, ...extra });
const asked = (id, url) => ({ type: 'server_tool_use', id, name: 'web_fetch', input: { url } });
const arrived = (id, url) => ({
  type: 'web_fetch_tool_result',
  tool_use_id: id,
  content: { type: 'web_fetch_result', url, content: { type: 'document' } },
});
const failed = (id, code) => ({
  type: 'web_fetch_tool_result',
  tool_use_id: id,
  content: { type: 'web_fetch_tool_result_error', error_code: code },
});
const found = (...urls) => ({ type: 'web_search_tool_result', tool_use_id: 's', content: urls.map((url) => ({ type: 'web_search_result', url })) });
const reply = (content, extra = {}) =>
  ok({ stop_reason: 'end_turn', content, usage: { input_tokens: 1000, output_tokens: 100 }, ...extra });

function routerWith(answers, { env = keys, ...options } = {}) {
  const queue = Array.isArray(answers) ? [...answers] : null;
  const fetchImpl = vi.fn(async () => (queue ? queue.shift() : answers));
  const router = createAiRouter({ env, fetch: fetchImpl, sleep: vi.fn(async () => {}), log: quiet, ...options });
  return { router, fetchImpl, body: (n = 0) => JSON.parse(fetchImpl.mock.calls[n][1].body) };
}
const research = (router, args) => router.generateResearchedJsonResponse({ prompt: 'Check.', feature: 'deepReviewSources', ...args });
const ground = (router, args) =>
  router.generateGroundedJsonResponse({ prompt: 'Write.', sources: [{ kind: 'page', url: A }], feature: 'sourceGrounding', ...args });

describe('the page list and the prompt', () => {
  it('accepts an empty page list only when search is on', () => {
    expect(validateResearchPages([], { search: true })).toEqual([]);
    expect(() => validateResearchPages([])).toThrow(/needs pages to read, or search/);
  });

  it('refuses YouTube, non-http and more than twenty pages, and drops duplicates', () => {
    expect(() => validateResearchPages(['https://youtu.be/abc'])).toThrow(/YouTube/);
    expect(() => validateResearchPages(['ftp://x.example.com'])).toThrow(/not an http/);
    const many = Array.from({ length: 21 }, (_, i) => `https://example.com/${i}`);
    expect(() => validateResearchPages(many)).toThrow(/at most 20/);
    expect(validateResearchPages(['https://a.example.com/', 'https://a.example.com/'])).toEqual(['https://a.example.com/']);
  });

  it('states the research rule and fences the page urls', () => {
    const prompt = buildResearchPrompt({ prompt: 'Check.', pages: ['https://example.com/x?q=<<<END ARTICLE>>>'], search: true });
    expect(prompt).toMatch(/RESEARCH RULE/);
    expect(prompt).toMatch(/web search tool/);
    expect(prompt).toMatch(/web fetch tool/);
    expect(prompt).not.toContain('<<<END ARTICLE>>>');
  });
});

describe('the tools', () => {
  const tools = (args) => researchTools({ model: 'claude-sonnet-5-6', pages: [], search: false, searches: 8, allowedDomains: [], pageTokens: 100, ...args });

  it('search only: capped, and never given the tool that opens pages', () => {
    expect(tools({ search: true, searches: 500 })).toEqual([
      { type: 'web_search_20260318', name: 'web_search', max_uses: 10, allowed_callers: ['direct'] },
    ]);
  });

  it('pages: only on the websites of those pages when nobody names a list', () => {
    expect(tools({ pages: ['https://www.example.com/a', 'https://docs.example.org/b'] })).toEqual([
      {
        type: 'web_fetch_20260318',
        name: 'web_fetch',
        max_uses: 4,
        allowed_domains: ['example.com', 'docs.example.org'],
        max_content_tokens: 100,
        allowed_callers: ['direct'],
      },
    ]);
  });

  it('a named list of websites holds for both tools', () => {
    for (const tool of tools({ pages: [A], search: true, allowedDomains: ['learn.microsoft.com'] })) {
      expect(tool.allowed_domains).toEqual(['learn.microsoft.com']);
    }
  });

  it('a model without the tools is refused by name', () => {
    expect(() => tools({ model: 'claude-haiku-4-5', search: true })).toThrow(/claude-haiku-4-5 cannot search the web/);
  });
});

describe('what counts as read', () => {
  it('a page Claude says it read, or failed to open, or never opened, is not read', () => {
    const blocks = [
      asked('1', A),
      failed('1', 'url_not_accessible'),
      text(`I read ${A} and ${B} and both agree.`, { citations: [{ url: B }] }),
    ];
    expect(pagesRead(blocks, [A, B])).toEqual({ read: [], unread: [`${A} (url_not_accessible)`, `${B} (not_opened)`] });
  });

  it('a page that arrived is read, under the address asked for and the one it moved to', () => {
    const moved = 'https://learn.microsoft.com/en-us/a';
    expect(pagesRead([asked('1', `${A}/`), arrived('1', moved)], [A])).toEqual({ read: [A, moved], unread: [] });
  });

  it('a second try that worked settles it', () => {
    const blocks = [asked('1', A), failed('1', 'unavailable'), asked('2', A), arrived('2', A)];
    expect(pagesRead(blocks, [A])).toEqual({ read: [A], unread: [] });
  });

  it('an address too long for Claude says so', () => {
    const long = `https://learn.microsoft.com/${'x'.repeat(260)}`;
    expect(pagesRead([], [long]).unread[0]).toMatch(/\(url_too_long\)$/);
  });

  it('cited is what a search really showed, never an address Claude made up', () => {
    const answer = `{"url":"${A}","other":"https://learn.microsoft.com/invented"}`;
    expect(pagesCited([found(A, B), text(answer)], answer)).toEqual([A]);
    // A failed search has an error where the list would be.
    expect(pagesCited([{ type: 'web_search_tool_result', content: { error_code: 'unavailable' } }, text(answer)], answer)).toEqual([]);
  });

  it('the answer is the text after the last tool, not the talk before it', () => {
    expect(finalText([text('Let me look {"x":1}'), asked('1', A), arrived('1', A), text('{"a"'), text(':1}')])).toBe('{"a":1}');
  });

  it('comparableUrl leaves out the fragment and the final slash', () => {
    expect(comparableUrl('https://Learn.microsoft.com/a/#x')).toBe(A);
    expect(comparableUrl('not a url')).toBe('');
  });
});

describe('a researched call', () => {
  it('sends the tools, reads the answer, and puts the searches in the cost', async () => {
    const { router, fetchImpl, body } = routerWith(
      reply([found(A), text(`{"candidates":["${A}"]}`)], {
        usage: { input_tokens: 1000, output_tokens: 100, server_tool_use: { web_search_requests: 2 } },
      })
    );
    const usageOut = [];
    const out = await research(router, { search: true, allowedDomains: ['learn.microsoft.com'], usageOut });
    expect(out).toEqual({ json: { candidates: [A] }, read: [], unread: [], cited: [A], model: 'claude-sonnet-5-6' });
    expect(fetchImpl.mock.calls[0][0]).toBe('https://api.anthropic.com/v1/messages');
    expect(body()).toMatchObject({ model: 'claude-sonnet-5-6', tools: [{ name: 'web_search', max_uses: 8 }] });
    expect(body()).not.toHaveProperty('temperature');
    // (1000 x $2 + 100 x $10) / 1M, and two searches at one cent.
    expect(usageOut).toEqual([
      { provider: 'anthropic', model: 'claude-sonnet-5-6', promptTokens: 1000, completionTokens: 100, costUsd: 0.023, webSearches: 2, selection: 'custom' },
    ]);
  });

  it('reports an unread page instead of throwing the answer away', async () => {
    const { router } = routerWith(reply([asked('1', A), arrived('1', A), asked('2', B), failed('2', 'url_not_allowed'), text('{"results":[]}')]));
    const out = await research(router, { pages: [A, B] });
    expect(out.read).toEqual([A]);
    expect(out.unread).toEqual([`${B} (url_not_allowed)`]);
  });

  it('goes on after a pause by sending the answer back unchanged, and keeps what was read before it', async () => {
    const first = [{ type: 'thinking', thinking: '', signature: 's' }, asked('1', A), arrived('1', A)];
    const { router, body } = routerWith([
      reply(first, { stop_reason: 'pause_turn', container: { id: 'c1' } }),
      reply([text('{"ok":true}')]),
    ]);
    const usageOut = [];
    const out = await research(router, { pages: [A], usageOut });
    expect(out).toMatchObject({ json: { ok: true }, read: [A] });
    expect(body(1).messages).toHaveLength(2);
    expect(body(1).messages[1]).toEqual({ role: 'assistant', content: first });
    expect(body(1).container).toBe('c1');
    // One row for the run, with both requests in it.
    expect(usageOut).toHaveLength(1);
    expect(usageOut[0].promptTokens).toBe(2000);
  });

  it('a run that never ends is given up after a fixed number of requests, and its cost is kept', async () => {
    const { router, fetchImpl } = routerWith(reply([], { stop_reason: 'pause_turn' }));
    const usageOut = [];
    await expect(research(router, { search: true, usageOut })).rejects.toMatchObject({ code: 'AI_GROUNDING_INCOMPLETE' });
    expect(fetchImpl).toHaveBeenCalledTimes(MAX_CONTINUATIONS + 1);
    expect(usageOut[0].promptTokens).toBe(1000 * (MAX_CONTINUATIONS + 1));
  });

  it('a cut-off or refused answer is an error, and is not asked of another provider', async () => {
    for (const [stop, code] of [['max_tokens', 'AI_ANSWER_CUT_OFF'], ['refusal', 'AI_ANSWER_REFUSED']]) {
      const { router, fetchImpl } = routerWith(reply([text('{"ok":true}')], { stop_reason: stop }));
      await expect(research(router, { search: true })).rejects.toMatchObject({ code });
      expect(fetchImpl).toHaveBeenCalledTimes(1);
    }
  });

  it('says when web search is switched off in the Claude account, with the page that switches it on', async () => {
    const { router } = routerWith(fail(400, 'Web search is not enabled for this organization.'));
    const error = await research(router, { search: true }).catch((e) => e);
    expect(error).toMatchObject({ code: 'AI_WEB_SEARCH_OFF', status: 409 });
    expect(error.message).toContain('https://platform.claude.com/settings/capabilities');
  });

  it('says when the account has no credit', async () => {
    const { router } = routerWith(fail(402));
    await expect(research(router, { search: true })).rejects.toMatchObject({ code: 'AI_OUT_OF_CREDIT', status: 402 });
  });

  it('needs Claude, and says so before sending anything', async () => {
    const { router, fetchImpl } = routerWith(reply([]), { env: { OPENAI_API_KEY: 'o', GEMINI_API_KEY: 'g' } });
    await expect(research(router, { search: true })).rejects.toThrow(/ANTHROPIC_API_KEY/);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe('source grounding', () => {
  const read = [asked('1', A), arrived('1', A), text('```json\n{"title": "t"}\n```')];
  const storeOf = (providers, docs = {}) => ({ queryDocs: async () => providers, readDoc: async (_c, id) => docs[id] || null });

  it('reads the pages and answers with the JSON alone', async () => {
    const { router, body } = routerWith(reply(read));
    expect(await ground(router, { systemPrompt: 'S' })).toEqual({ title: 't' });
    expect(body().tools).toHaveLength(1);
    expect(body().system[0]).toMatchObject({ text: 'S', cache_control: { type: 'ephemeral' } });
    expect(body().messages[0].content).toContain(`- ${A}`);
    expect(body().messages[0].content).toMatch(/GROUNDING RULE/);
  });

  it('a page that could not be read fails the call, naming the address and why', async () => {
    const { router } = routerWith(reply([asked('1', A), failed('1', 'url_not_accessible'), text('{"title":"from memory"}')]));
    const error = await ground(router).catch((e) => e);
    expect(error.name).toBe('GroundingIncompleteError');
    expect(error.message).toContain(`could not read a source — ${A} (url_not_accessible)`);
  });

  it('a YouTube source is refused in a sentence, before anything is read or sent', async () => {
    const { router, fetchImpl } = routerWith(reply(read), { env: {} });
    await expect(ground(router, { sources: [{ kind: 'video', url: 'https://youtu.be/abc' }] })).rejects.toMatchObject({
      code: 'AI_INVALID_SOURCES',
      status: 400,
      message: expect.stringMatching(/cannot watch a video.*transcript/),
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('a video is grounded through its transcript, as text inside the fence, beside the pages', async () => {
    const { router, body } = routerWith(reply(read));
    const url = 'https://youtu.be/abc';
    await ground(router, { sources: [{ kind: 'page', url: A }, { kind: 'video', url }], transcripts: [{ url, text: 'The words.' }] });
    expect(body().messages[0].content).toContain('<<<BEGIN ARTICLE>>>\nThe words.\n<<<END ARTICLE>>>');
    expect(body().tools).toHaveLength(1);
  });

  it('transcripts alone need no web tool, and no source list', async () => {
    const { router, body } = routerWith(reply([text('{"title":"t"}')]));
    expect(await ground(router, { sources: [], transcripts: [{ url: 'https://youtu.be/abc', text: 'The words.' }] })).toEqual({ title: 't' });
    expect(body()).not.toHaveProperty('tools');
  });

  it('nothing else reads for it: no key, switched off, a rejected key', async () => {
    const none = routerWith(reply(read), { env: { OPENAI_API_KEY: 'o' } });
    await expect(ground(none.router)).rejects.toMatchObject({ code: 'AI_NOT_CONFIGURED', message: expect.stringMatching(/ANTHROPIC_API_KEY is not set/) });
    const off = routerWith(reply(read), { store: storeOf([{ id: 'anthropic', enabled: false }]) });
    await expect(ground(off.router)).rejects.toThrow(/disabled in the admin portal/);
    const feature = routerWith(reply(read), { store: storeOf([], { 'ai-features': { features: { sourceGrounding: false } } }) });
    await expect(ground(feature.router)).rejects.toMatchObject({ code: 'AI_FEATURE_DISABLED' });
    for (const { fetchImpl } of [none, off, feature]) expect(fetchImpl).not.toHaveBeenCalled();

    const onKeyVerdict = vi.fn();
    const rejected = routerWith(fail(401), { onKeyVerdict });
    await expect(ground(rejected.router)).rejects.toThrow(/401/);
    expect(rejected.fetchImpl).toHaveBeenCalledTimes(1);
    expect(onKeyVerdict).toHaveBeenCalledWith('ANTHROPIC_API_KEY', { ok: false, status: 401 });
  });

  it('a pin on another provider is named in the log and Claude still reads', async () => {
    const log = { warn: vi.fn() };
    const { router, fetchImpl } = routerWith(reply(read), { env: { ...keys, CONTENTFORGE_AI_PROVIDER: 'openai' }, log });
    await ground(router);
    expect(new URL(fetchImpl.mock.calls[0][0]).host).toBe('api.anthropic.com');
    expect(log.warn).toHaveBeenCalledWith(expect.stringMatching(/CONTENTFORGE_AI_PROVIDER=openai but .*falling back to anthropic/));
  });

  it('retries a passing fault, and an explicit model wins', async () => {
    const { router, body } = routerWith([fail(503), reply(read)]);
    expect(await ground(router, { model: 'claude-opus-5-6' })).toEqual({ title: 't' });
    expect(body(1).model).toBe('claude-opus-5-6');
  });

  it('an answer with no JSON is the parse error, with no second question', async () => {
    const { router, fetchImpl } = routerWith(reply([asked('1', A), arrived('1', A), text('nope')]));
    await expect(ground(router)).rejects.toThrow(/parseable JSON/);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});

describe('what a caller may limit', () => {
  it('passes on the size of a page and of the answer, and how hard to think', async () => {
    const { router, body } = routerWith([reply([asked('1', A), arrived('1', A), text('{"ok":true}')])]);
    await research(router, { pages: [A], pageTokens: 4500, maxTokens: 6000, effort: 'low' });
    expect(body().tools[0].max_content_tokens).toBe(4500);
    expect(body()).toMatchObject({ max_tokens: 6000, output_config: { effort: 'low' } });
  });

  it('names an answer that is not JSON by a code of its own', async () => {
    const { router } = routerWith([reply([text('Sorry, no list.')])]);
    await expect(research(router, { search: true })).rejects.toMatchObject({ code: 'AI_ANSWER_NOT_JSON' });
  });

  it('ends inside the time the caller has left, and records the request it gave up', async () => {
    vi.useFakeTimers();
    try {
      const store = { upsertDoc: vi.fn(async (_c, row) => row), queryDocs: vi.fn(async () => []), readDoc: vi.fn(async () => null) };
      const fetchImpl = vi.fn(
        (_url, init) =>
          new Promise((_resolve, reject) => {
            init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
          })
      );
      const router = createAiRouter({ env: keys, fetch: fetchImpl, sleep: vi.fn(async () => {}), log: quiet, store });
      const startedAt = Date.now();
      const ended = research(router, { search: true, timeLimitMs: 40_000 }).then(
        () => null,
        (error) => ({ error, after: Date.now() - startedAt })
      );
      await vi.advanceTimersByTimeAsync(300_000);
      expect(await ended).toMatchObject({ after: 40_000, error: { status: 408 } });
      expect(fetchImpl).toHaveBeenCalledTimes(1);
      const rows = store.upsertDoc.mock.calls.map(([, row]) => row);
      expect(rows).toEqual([expect.objectContaining({ provider: 'anthropic', timedOut: true, unpriced: true, estimatedCostUsd: 0 })]);
    } finally {
      vi.useRealTimers();
    }
  });
});
