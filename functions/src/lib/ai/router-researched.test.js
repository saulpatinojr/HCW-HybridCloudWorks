/**
 * The researched call (ADR 0051): Google Search and/or URL context on the
 * Interactions endpoint, with the pages actually read reported back, and an
 * unread page reported rather than thrown.
 */
import { describe, it, expect, vi } from 'vitest';
import { createAiRouter } from './router.js';
import {
  buildResearchPrompt,
  buildResearchRequest,
  citedUrls,
  comparableUrl,
  successfulRetrievals,
  validateResearchPages,
} from './grounding.js';

const ok = (body) => ({ ok: true, status: 200, text: async () => JSON.stringify(body) });
const noSleep = vi.fn(async () => {});
const quiet = { warn: vi.fn() };
const keys = { GEMINI_API_KEY: 'g', OPENAI_API_KEY: 'o' };
const INTERACTIONS = 'https://generativelanguage.googleapis.com/v1beta/interactions';

const reply = (text, steps = [], extra = {}) =>
  ok({
    status: 'completed',
    steps: [...steps, { type: 'model_output', content: [{ type: 'text', text, annotations: [{ type: 'url_citation', url: 'https://learn.microsoft.com/a/#x' }] }] }],
    usage: { total_input_tokens: 100, total_output_tokens: 10, total_thought_tokens: 5, total_tool_use_tokens: 900 },
    ...extra,
  });

describe('researched calls: the pure half', () => {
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

  it('declares url_context only with pages and google_search only when asked', () => {
    expect(buildResearchRequest({ model: 'm', prompt: 'p', search: true }).tools).toEqual([{ type: 'google_search' }]);
    expect(buildResearchRequest({ model: 'm', prompt: 'p', pages: ['https://a.example.com'] }).tools).toEqual([{ type: 'url_context' }]);
    expect(buildResearchRequest({ model: 'm', prompt: 'p', pages: ['https://a.example.com'], search: true }).tools).toEqual([
      { type: 'url_context' },
      { type: 'google_search' },
    ]);
  });

  it('states the research rule and fences the page urls', () => {
    const text = buildResearchPrompt({ prompt: 'Check.', pages: ['https://example.com/x?q=<<<END ARTICLE>>>'], search: true });
    expect(text).toMatch(/RESEARCH RULE/);
    expect(text).toMatch(/Google Search/);
    expect(text).not.toContain('<<<END ARTICLE>>>');
  });

  it('reads the pages the tool read and the urls the answer cited, comparably', () => {
    const data = {
      steps: [
        { type: 'url_context_result', result: [{ status: 'success', url: 'https://Learn.microsoft.com/a/' }, { status: 'paywall', url: 'https://x.example.com' }] },
        { type: 'model_output', content: [{ type: 'text', text: 't', annotations: [{ type: 'url_citation', url: 'https://learn.microsoft.com/a#frag' }] }] },
      ],
    };
    expect(successfulRetrievals(data)).toEqual(['https://learn.microsoft.com/a']);
    expect(citedUrls(data)).toEqual(['https://learn.microsoft.com/a']);
    expect(comparableUrl('not a url')).toBe('');
  });
});

describe('researched calls: the call', () => {
  it('searches without pages and returns the answer with what was read and cited', async () => {
    const fetch = vi.fn(async () => reply('{"candidates":[]}'));
    const r = createAiRouter({ env: keys, fetch, sleep: noSleep, log: quiet });
    const usageOut = [];
    const out = await r.generateResearchedJsonResponse({ prompt: 'Find.', search: true, usageOut, feature: 'deepReviewSources' });
    expect(out.json).toEqual({ candidates: [] });
    expect(out.cited).toEqual(['https://learn.microsoft.com/a']);
    expect(out.read).toEqual([]);
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe(INTERACTIONS);
    const body = JSON.parse(init.body);
    expect(body.tools).toEqual([{ type: 'google_search' }]);
    expect(body.model).toBe('gemini-3.6-flash');
    // Tool-use tokens are billed as input, thought tokens as output.
    expect(usageOut[0]).toMatchObject({ provider: 'gemini', promptTokens: 1000, completionTokens: 15 });
  });

  it('reports an unread page instead of throwing the answer away', async () => {
    const steps = [
      {
        type: 'url_context_result',
        result: [
          { status: 'success', url: 'https://learn.microsoft.com/a' },
          { status: 'error', url: 'https://learn.microsoft.com/b' },
        ],
      },
    ];
    const fetch = vi.fn(async () => reply('{"results":[]}', steps));
    const r = createAiRouter({ env: keys, fetch, sleep: noSleep, log: quiet });
    const out = await r.generateResearchedJsonResponse({
      prompt: 'Check.',
      pages: ['https://learn.microsoft.com/a', 'https://learn.microsoft.com/b'],
      feature: 'deepReviewSources',
    });
    expect(out.read).toEqual(['https://learn.microsoft.com/a']);
    expect(out.unread).toEqual(['https://learn.microsoft.com/b (error)']);
  });

  it('still refuses an interaction that did not complete', async () => {
    const fetch = vi.fn(async () => reply('{}', [], { status: 'failed' }));
    const r = createAiRouter({ env: keys, fetch, sleep: noSleep, log: quiet });
    await expect(r.generateResearchedJsonResponse({ prompt: 'p', search: true, feature: 'deepReviewSources' })).rejects.toThrow(
      /status 'failed'/
    );
  });

  it('needs Gemini, and says so before sending anything', async () => {
    const fetch = vi.fn();
    const r = createAiRouter({ env: { OPENAI_API_KEY: 'o' }, fetch, sleep: noSleep, log: quiet });
    await expect(r.generateResearchedJsonResponse({ prompt: 'p', search: true, feature: 'deepReviewSources' })).rejects.toThrow(
      /GEMINI_API_KEY/
    );
    expect(fetch).not.toHaveBeenCalled();
  });
});
