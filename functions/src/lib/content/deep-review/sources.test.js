import { describe, it, expect, vi } from 'vitest';
import { AI_TASKS } from '../../ai/tasks.js';
import { CLAUDE_WEB_SEARCH_USD } from '../../ai/model-tables.js';
import { getCostEstimate } from '../../ai/router-base.js';
import { MAX_PAGES, OFFICIAL_HOSTS, batchesOf, checkClaims, isOfficialUrl, judgeClaim, linksInDraft, pagesForBatch } from './sources.js';

const LEARN = 'https://learn.microsoft.com/azure/foundry/how-to/create-cost-controls';
const claim = (id, extra = {}) => ({ id, claim: `claim ${id}`, quote: `quote ${id}`, kind: 'fact', product: '', search: '', location: null, ...extra });

describe('official sources', () => {
  it('counts vendor documentation hosts and their subdomains, over https only', () => {
    expect(isOfficialUrl(LEARN)).toBe(true);
    expect(isOfficialUrl('https://docs.aws.amazon.com/lambda/latest/dg/x.html')).toBe(true);
    expect(isOfficialUrl('http://learn.microsoft.com/x')).toBe(false);
    expect(isOfficialUrl('https://learn.microsoft.com.evil.example/x')).toBe(false);
    expect(isOfficialUrl('https://medium.com/x')).toBe(false);
    // Anyone can publish there, so a draft could cite its own gist or package.
    expect(isOfficialUrl('https://github.com/someone/gist')).toBe(false);
    expect(isOfficialUrl('https://gist.github.com/someone/1')).toBe(false);
    expect(isOfficialUrl('https://pypi.org/project/x')).toBe(false);
    expect(isOfficialUrl('https://techcommunity.microsoft.com/t5/x')).toBe(false);
    expect(isOfficialUrl('https://docs.github.com/en/actions')).toBe(true);
  });

  it('collects the draft links, trimming punctuation', () => {
    expect(linksInDraft(`See [a](${LEARN}). Or {"url":"https://docs.github.com/x"}, and https://example.com/y.`)).toEqual([
      LEARN,
      'https://docs.github.com/x',
      'https://example.com/y',
    ]);
  });

  it('builds a batch page list from official candidates first, at most eight, the best page of each claim first', () => {
    const found = { candidates: [{ id: 'c1', urls: [LEARN, 'https://evil.example.com/x', 'https://learn.microsoft.com/third'] }] };
    const pages = pagesForBatch(found, [`${LEARN}/`], ['https://docs.github.com/x']);
    expect(pages).toEqual([LEARN, 'https://docs.github.com/x']);
    const many = Array.from({ length: 30 }, (_, i) => `https://learn.microsoft.com/p${i}`);
    expect(pagesForBatch({}, [], many)).toHaveLength(MAX_PAGES);
    const two = { candidates: ['a', 'b'].map((id) => ({ id, urls: [1, 2].map((n) => `https://learn.microsoft.com/${id}${n}`) })) };
    expect(pagesForBatch(two, [], []).map((url) => url.slice(-2))).toEqual(['a1', 'b1', 'a2', 'b2']);
  });
});

describe('judging a claim', () => {
  const read = new Set(['https://learn.microsoft.com/azure/foundry/how-to/create-cost-controls']);
  it('verifies only from an official page that was read in the same call', () => {
    expect(judgeClaim(claim('c1'), { status: 'supported', sourceUrl: `${LEARN}#alerts`, evidence: 'yes' }, read)).toMatchObject({
      status: 'verified',
      source: `${LEARN}#alerts`,
    });
    expect(judgeClaim(claim('c1'), { status: 'supported', sourceUrl: 'https://learn.microsoft.com/other' }, read)).toMatchObject({
      status: 'unverified',
      note: expect.stringMatching(/not read/),
    });
    expect(judgeClaim(claim('c1'), { status: 'supported', sourceUrl: 'https://blog.example.com/x' }, read).status).toBe('unverified');
    expect(judgeClaim(claim('c1'), undefined, read).status).toBe('unverified');
  });

  it('marks a contradicted claim incorrect with the correction', () => {
    expect(judgeClaim(claim('c1'), { status: 'contradicted', sourceUrl: LEARN, evidence: 'once', correction: 'say once' }, read)).toMatchObject({
      status: 'incorrect',
      correction: 'say once',
    });
  });
});

describe('checking the claims', () => {
  const research = (impl) => ({ generateResearchedJsonResponse: vi.fn(impl) });

  it('searches, then reads, and passes opinions through untouched', async () => {
    const ai = research(async ({ search }) =>
      search
        ? { json: { candidates: [{ id: 'c1', urls: [LEARN] }] }, read: [], unread: [], cited: [] }
        : { json: { results: [{ id: 'c1', status: 'supported', sourceUrl: LEARN, evidence: 'ok' }] }, read: [LEARN], unread: [], cited: [] }
    );
    const out = await checkClaims({ ai, claims: [claim('c1'), claim('c2', { kind: 'opinion' })], body: '' });
    expect(out.claims.map((c) => c.status)).toEqual(['verified', 'opinion']);
    expect(out.sources).toEqual([{ url: LEARN, read: true }]);
    const [find, readCall] = ai.generateResearchedJsonResponse.mock.calls.map((c) => c[0]);
    expect(find).toMatchObject({ search: true, feature: 'deepReviewSources' });
    expect(find.pages).toBeUndefined();
    expect(readCall).toMatchObject({ pages: [LEARN], feature: 'deepReviewSources' });
    // Both passes stay on official sites, and the paid searches follow the claims.
    expect(find.searches).toBe(3);
    for (const call of [find, readCall]) expect(call.allowedDomains).toBe(OFFICIAL_HOSTS);
  });

  it('marks every claim unverified when no official page turns up, without a read call', async () => {
    const ai = research(async () => ({ json: { candidates: [] }, read: [], unread: [], cited: [] }));
    const out = await checkClaims({ ai, claims: [claim('c1')], body: '' });
    expect(out.claims[0]).toMatchObject({ status: 'unverified', note: expect.stringMatching(/No official/) });
    expect(ai.generateResearchedJsonResponse).toHaveBeenCalledTimes(1);
  });

  it('retries a failed pass once, and fails the review when it fails again', async () => {
    let calls = 0;
    const flaky = research(async () => {
      calls += 1;
      if (calls === 1) throw Object.assign(new Error('503'), { status: 503 });
      return { json: { candidates: [] }, read: [], unread: [], cited: [] };
    });
    await expect(checkClaims({ ai: flaky, claims: [claim('c1')], body: '' })).resolves.toBeTruthy();
    const broken = research(async () => {
      throw Object.assign(new Error('down'), { status: 503 });
    });
    await expect(checkClaims({ ai: broken, claims: [claim('c1')], body: '' })).rejects.toThrow('down');
    expect(broken.generateResearchedJsonResponse).toHaveBeenCalledTimes(2);
  });

  it('retries an answer in the wrong shape, and fails the review when the retry is wrong too', async () => {
    const ai = research(async ({ search }) =>
      search
        ? { json: { candidates: [{ id: 'c1', urls: [LEARN] }] }, read: [], unread: [], cited: [] }
        : { json: { results: [{ id: 'someone-else', status: 'supported' }] }, read: [LEARN], unread: [], cited: [] }
    );
    await expect(checkClaims({ ai, claims: [claim('c1')], body: '' })).rejects.toThrow(/shape it was not asked for/);
    expect(ai.generateResearchedJsonResponse).toHaveBeenCalledTimes(3);
    const noList = research(async () => ({ json: {}, read: [], unread: [], cited: [] }));
    await expect(checkClaims({ ai: noList, claims: [claim('c1')], body: '' })).rejects.toThrow(/shape/);
  });

  it.each([
    ['no credit', { code: 'AI_OUT_OF_CREDIT', status: 402 }],
    ['web search off', { code: 'AI_WEB_SEARCH_OFF', status: 409 }],
    ['the run used up its time', { code: 'AI_GROUNDING_INCOMPLETE', status: 504 }],
    ['cut off', { code: 'AI_ANSWER_UNFINISHED', status: 502 }],
    ['timed out', { status: 408 }],
    ['a refused request', { status: 400 }],
  ])('asks only once after %s', async (_name, fields) => {
    const ai = research(async () => {
      throw Object.assign(new Error('x'), fields);
    });
    await expect(checkClaims({ ai, claims: [claim('c1')], body: '' })).rejects.toThrow(fields.status === 408 ? /took too long/ : 'x');
    expect(ai.generateResearchedJsonResponse).toHaveBeenCalledTimes(1);
  });

  it('asks again after an answer that was not JSON', async () => {
    const ai = research(async () => {
      throw Object.assign(new Error('x'), { code: 'AI_ANSWER_NOT_JSON', status: 502 });
    });
    await expect(checkClaims({ ai, claims: [claim('c1')], body: '' })).rejects.toThrow('x');
    expect(ai.generateResearchedJsonResponse).toHaveBeenCalledTimes(2);
  });

  it('gives every run what is left of the review, and stops with a plain sentence when it is used up', async () => {
    let left = 500_000;
    const ai = research(async () => {
      left -= 480_000;
      return { json: { candidates: [{ id: 'c1', urls: [LEARN] }] }, read: [], unread: [], cited: [] };
    });
    await expect(checkClaims({ ai, claims: [claim('c1')], body: '', timeLeft: () => left })).rejects.toThrow(/ran out of time/);
    expect(ai.generateResearchedJsonResponse).toHaveBeenCalledTimes(1);
    expect(ai.generateResearchedJsonResponse.mock.calls[0][0].timeLimitMs).toBe(500_000);
  });

  it('starts no other batch once one has failed', async () => {
    const ai = research(async () => {
      throw Object.assign(new Error('x'), { status: 400 });
    });
    const claims = Array.from({ length: 60 }, (_, i) => claim(`c${i}`));
    await expect(checkClaims({ ai, claims, body: '' })).rejects.toThrow('x');
    expect(ai.generateResearchedJsonResponse).toHaveBeenCalledTimes(3);
  });

  it('starts no page reading in the other batches once one has failed', async () => {
    let calls = 0;
    const finish = [];
    const ai = research(async ({ search }) => {
      calls += 1;
      if (!search) throw new Error('a page reading was started');
      if (calls === 1) throw Object.assign(new Error('no credit'), { code: 'AI_OUT_OF_CREDIT' });
      await new Promise((resolve) => finish.push(resolve));
      return { json: { candidates: [{ id: 'c1', urls: [`${LEARN}a`] }] }, read: [], unread: [], cited: [] };
    });
    const claims = Array.from({ length: 30 }, (_, i) => claim(`c${i}`));
    await expect(checkClaims({ ai, claims, body: '' })).rejects.toThrow('no credit');
    finish.forEach((resolve) => resolve());
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(ai.generateResearchedJsonResponse).toHaveBeenCalledTimes(3);
  });

  it('a review of 60 claims stays under three dollars when every run uses all it may (header: WHAT A REVIEW CAN COST)', async () => {
    const calls = [];
    const ai = research(async (args) => {
      calls.push(args);
      return args.search
        ? { json: { candidates: Array.from({ length: 20 }, (_, i) => ({ id: `x${i}`, urls: [`${LEARN}${i}`] })) }, read: [], unread: [], cited: [] }
        : { json: { results: [{ id: args.prompt.match(/- (c\d+):/)[1], status: 'not_settled' }] }, read: [], unread: [], cited: [] };
    });
    await checkClaims({ ai, claims: Array.from({ length: 60 }, (_, i) => claim(`c${i}`)), body: '' });
    const usd = (inTokens, outTokens) => getCostEstimate('anthropic', 'claude-sonnet-5-6', inTokens, outTokens);
    const passes = 2 * usd(8_000, AI_TASKS.deepReview.claude.maxTokens);
    const runs = calls.map((c) =>
      c.search ? c.searches * CLAUDE_WEB_SEARCH_USD + usd(2_000 + c.searches * 2_000, c.maxTokens) : usd(2_000 + (c.pages.length + 2) * c.pageTokens, c.maxTokens)
    );
    const total = runs.reduce((sum, one) => sum + one, passes);
    expect(calls).toHaveLength(12);
    expect(total).toBeGreaterThan(2.4);
    expect(total).toBeLessThan(2.8);
  });

  it('splits the claims into batches of ten', () => {
    expect(batchesOf(Array.from({ length: 17 }, (_, i) => i)).map((b) => b.length)).toEqual([10, 7]);
  });
});
