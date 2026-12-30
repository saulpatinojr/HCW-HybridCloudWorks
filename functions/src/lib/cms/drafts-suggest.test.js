/** The AI button beside Title and Subtitle on Drafts. Made-up drafts only. */
import { describe, expect, it, vi } from 'vitest';
import { createDraftsHandlers } from './drafts-handlers.js';
import { LINES, MAX_BODY_SENT, SUGGEST_AI_BUDGET_MS, buildSuggestPrompt, parseSuggestRequest, usableOptions } from './drafts-suggest.js';

const BODY = { field: 'title', title: 'Old title', subtitle: 'Old subtitle', body: '## A\n\nThe example text.' };
const PROFILE = { interestAreas: [{ label: 'Hybrid Architecture' }], speakingTopics: [{ title: 'Example talk' }], wordSoup: 'I like boring pipelines.' };

function setup({ answer = { options: ['One', 'Two', 'Three'] }, role = {}, prompts = { extraBannedPhrases: ['secret sauce'] } } = {}) {
  const ai = { generateJsonResponse: vi.fn(async () => { if (answer instanceof Error) throw answer; return answer; }) };
  // Only a signed-in person's hidden-origin check may look at the store: any write is a failure.
  const refuse = vi.fn(async () => { throw new Error('the suggestion touched the store'); });
  const store = { queryDocs: refuse, readDoc: refuse, createDoc: refuse, patchDoc: refuse, upsertDoc: refuse, deleteDocIfMatch: refuse };
  const log = { warn: vi.fn() };
  const guard = { requireRole: vi.fn(async () => ({ user: { oid: 'u1' }, ...role })) };
  const config = { loadForgePrompts: async () => prompts, loadForgeProfile: async () => PROFILE };
  const handlers = createDraftsHandlers({ guard, store, ai, config, log, env: {} });
  const ask = async (body) => {
    const text = JSON.stringify(body);
    const response = await handlers.suggest(new Request('https://example.com/api/cms/drafts/suggest', { method: 'POST', body: text }), { error: vi.fn(), warn: vi.fn() });
    return { status: response.status, body: JSON.parse(response.body) };
  };
  return { ask, ai, refuse, log, guard };
}

const coded = (code) => Object.assign(new Error('provider words quoting the draft'), { code });

describe('POST cms/drafts/suggest', () => {
  it('answers three lines, and neither reads nor writes a draft', async () => {
    const { ask, ai, refuse, guard } = setup();
    expect(await ask(BODY)).toEqual({ status: 200, body: { ok: true, field: 'title', options: ['One', 'Two', 'Three'] } });
    expect(refuse).not.toHaveBeenCalled();
    expect(guard.requireRole).toHaveBeenCalledWith(expect.anything(), 'editor');
    expect(ai.generateJsonResponse).toHaveBeenCalledWith(expect.objectContaining({ feature: 'forgeAssist', budgetMs: SUGGEST_AI_BUDGET_MS }));
  });

  it('asks no model without the editor role', async () => {
    const { ask, ai } = setup({ role: { error: { status: 403, body: '{}' } } });
    expect((await ask(BODY)).status).toBe(403);
    expect(ai.generateJsonResponse).not.toHaveBeenCalled();
  });

  it.each([
    [{ ...BODY, field: 'body' }, 'BAD_FIELD'],
    [{ ...BODY, field: 'toString' }, 'BAD_FIELD'],
    [{ field: 'title', title: 'Only the line being replaced' }, 'NOTHING_TO_READ'],
    [{ field: 'subtitle', subtitle: 'Only this', body: '  ' }, 'NOTHING_TO_READ'],
  ])('refuses %j before a model is asked', async (body, code) => {
    const { ask, ai } = setup();
    expect(await ask(body)).toMatchObject({ status: 400, body: { ok: false, code } });
    expect(ai.generateJsonResponse).not.toHaveBeenCalled();
  });

  it.each([
    [coded('AI_FEATURE_DISABLED'), 409, 'AI_FEATURE_DISABLED'],
    [coded('AI_NOT_CONFIGURED'), 503, 'AI_NOT_CONFIGURED'],
    [coded('AI_BUDGET_EXHAUSTED'), 504, 'TIMEOUT'],
    [coded('ANYTHING'), 502, 'AI_FAILED'],
    [{ options: [] }, 502, 'INVALID_ANSWER'],
    [null, 502, 'INVALID_ANSWER'],
  ])('says what went wrong without the provider\'s words (%#)', async (answer, status, code) => {
    const { ask, log } = setup({ answer });
    const res = await ask(BODY);
    expect(res).toMatchObject({ status, body: { ok: false, code } });
    expect(JSON.stringify([res, log.warn.mock.calls])).not.toContain('provider words');
  });
});

describe('the prompt', () => {
  const value = (extra) => parseSuggestRequest({ ...BODY, ...extra }).value;

  it('carries the topics, the lines already shown and the rule against made-up stories', () => {
    const { systemPrompt, prompt } = buildSuggestPrompt(value({ avoid: ['Shown before'] }), { profile: PROFILE, prompts: { extraBannedPhrases: ['secret sauce'] } });
    expect(systemPrompt).toContain('smart and has impact');
    // The voice itself is put in front by the AI router (writing-guidelines/prompt.test.js).
    for (const theme of ['Hybrid Architecture', 'Example talk', 'boring pipelines', 'secret sauce']) expect(systemPrompt).toContain(theme);
    expect(prompt).toContain('Shown before');
    expect(prompt).toContain('The example text.');
  });

  it('asks for a short, witty subtitle, and works with no stored settings', () => {
    const { systemPrompt } = buildSuggestPrompt(value({ field: 'subtitle' }));
    expect(systemPrompt).toContain('informative first and witty second');
    expect(systemPrompt).toContain(`At most ${LINES.subtitle.aim} characters`);
  });

  it('sends a bounded part of a very long article', () => {
    expect(value({ body: 'x'.repeat(MAX_BODY_SENT + 10) }).article).toHaveLength(MAX_BODY_SENT);
  });
});

describe('the lines worth showing', () => {
  const given = { field: 'title', title: 'Old title', subtitle: '', avoid: ['Shown before'] };
  it('drops what is long, repeated, dashed, banned or not text, and tidies the rest', () => {
    const options = [
      '"A  quoted\nline"', 'old title.', 'Shown before', 'a quoted line', 'One \u2014 two', 'The secret sauce of azd', 'x'.repeat(LINES.title.limit + 1), 7, null, 'Second', 'Third', 'Fourth',
    ];
    expect(usableOptions({ options }, given, ['secret sauce'])).toEqual(['A quoted line', 'Second', 'Third']);
  });
  it('keeps the marks of a line that quotes something', () => {
    const line = '"Works on my machine" is not "done"';
    expect(usableOptions({ options: [line] }, given)).toEqual([line]);
  });
  it('reads an answer of another shape as nothing', () => {
    expect(usableOptions({ options: 'One' }, given)).toEqual([]);
  });
});
