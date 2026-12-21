import { describe, it, expect, vi } from 'vitest';
import { MIN_REVIEW_WORDS, deepReviewJobRefusal, parseDeepReviewPayload, runDeepReviewJob } from './job.js';

const NOW = new Date('2026-12-20T12:00:00Z');
const now = () => NOW;
// A made-up post, long enough to review (no real article is kept in tests).
const BODY = `## Quotas\n\n${'The acme service allows ten widgets per region. '.repeat(30)}\n\n## TL;DR :)\n\nTen widgets.`;
const draftDoc = (extra = {}) => ({ id: 'd1', title: 'Ten widgets', publishTarget: 'blog', postContent: BODY, ...extra });

const fakeAi = () => ({
  generateJsonResponse: vi.fn(async ({ systemPrompt }) =>
    systemPrompt.includes('fact-check desk')
      ? { claims: [{ quote: 'allows ten widgets per region', claim: 'Ten widgets per region.', kind: 'number' }] }
      : { findings: [] }
  ),
  generateResearchedJsonResponse: vi.fn(async ({ search }) =>
    search
      ? { json: { candidates: [{ id: 'c1', urls: ['https://learn.microsoft.com/acme/limits'] }] }, read: [], unread: [], cited: [] }
      : {
          json: { results: [{ id: 'c1', status: 'contradicted', sourceUrl: 'https://learn.microsoft.com/acme/limits', evidence: 'twenty widgets', correction: 'Twenty.' }] },
          read: ['https://learn.microsoft.com/acme/limits'],
          unread: [],
          cited: [],
        }
  ),
});

const storeWith = (doc) => ({ readDoc: vi.fn(async () => doc), patchDoc: vi.fn(async () => ({})) });

describe('the deep-review job', () => {
  it('parses its payload', () => {
    expect(parseDeepReviewPayload({ contentId: ' d1 ' })).toEqual({ value: { contentId: 'd1' } });
    expect(parseDeepReviewPayload({})).toMatchObject({ error: expect.any(String) });
    expect(parseDeepReviewPayload({ contentId: 'x'.repeat(201) })).toMatchObject({ error: expect.any(String) });
  });

  it('refuses a missing draft, a short one, and a second run while one is running', () => {
    expect(deepReviewJobRefusal(null, 'd1', { now })).toMatch(/No draft/);
    expect(deepReviewJobRefusal(draftDoc({ postContent: 'short' }), 'd1', { now })).toMatch(new RegExp(`${MIN_REVIEW_WORDS} words`));
    const running = draftDoc({ deepReview: { status: 'running', jobId: 'other', startedAt: '2026-12-20T11:58:00Z' } });
    expect(deepReviewJobRefusal(running, 'd1', { jobId: 'mine', now })).toMatch(/already running/);
    const dead = draftDoc({ deepReview: { status: 'running', jobId: 'other', startedAt: '2026-12-20T11:00:00Z' } });
    expect(deepReviewJobRefusal(dead, 'd1', { jobId: 'mine', now })).toBeNull();
    const planted = draftDoc({ deepReview: { status: 'running', startedAt: '2030-01-01T00:00:00Z' } });
    expect(deepReviewJobRefusal(planted, 'd1', { jobId: 'mine', now })).toBeNull();
  });

  it('marks the review running, then stores the complete review with its verdict', async () => {
    const store = storeWith(draftDoc());
    const result = await runDeepReviewJob({ contentId: 'd1' }, { store, ai: fakeAi(), job: { id: 'j1' }, now });
    expect(result).toMatchObject({ contentId: 'd1', verdict: 'CHANGES_REQUIRED' });
    const [first, second] = store.patchDoc.mock.calls;
    expect(first[2].deepReview).toMatchObject({ status: 'running', jobId: 'j1', startedAt: NOW.toISOString() });
    const review = second[2].deepReview;
    expect(review).toMatchObject({ status: 'complete', verdict: 'CHANGES_REQUIRED', jobId: 'j1' });
    expect(review.findings[0]).toMatchObject({ area: 'facts', blocking: true, location: 'Section “Quotas”, paragraph 1' });
    expect(review.claims[0]).toMatchObject({ status: 'incorrect', source: 'https://learn.microsoft.com/acme/limits' });
    // Only the one field is written.
    expect(Object.keys(second[2])).toEqual(['deepReview']);
  });

  it('stores a failed review and fails the job when a pass breaks', async () => {
    const store = storeWith(draftDoc());
    const ai = fakeAi();
    ai.generateResearchedJsonResponse.mockRejectedValue(new Error('upstream exploded with a secret token'));
    await expect(runDeepReviewJob({ contentId: 'd1' }, { store, ai, job: { id: 'j1' }, now })).rejects.toThrow();
    const last = store.patchDoc.mock.calls.at(-1)[2].deepReview;
    expect(last).toMatchObject({ status: 'failed', verdict: null });
    expect(last.error).toEqual(expect.any(String));
  });

  it('writes nothing for a refused run', async () => {
    const store = storeWith(null);
    await expect(runDeepReviewJob({ contentId: 'd1' }, { store, ai: fakeAi(), now })).rejects.toThrow(/No draft/);
    expect(store.patchDoc).not.toHaveBeenCalled();
  });
});
