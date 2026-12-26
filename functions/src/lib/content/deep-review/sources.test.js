import { describe, it, expect, vi } from 'vitest';
import { OFFICIAL_HOSTS, batchesOf, checkClaims, isOfficialUrl, judgeClaim, linksInDraft, pagesForBatch } from './sources.js';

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

  it('builds a batch page list from official candidates first, at most 20, without duplicates', () => {
    const found = { candidates: [{ id: 'c1', urls: [LEARN, 'https://evil.example.com/x', 'https://learn.microsoft.com/third'] }] };
    const pages = pagesForBatch(found, [`${LEARN}/`], ['https://docs.github.com/x']);
    expect(pages).toEqual([LEARN, 'https://docs.github.com/x']);
    const many = Array.from({ length: 30 }, (_, i) => `https://learn.microsoft.com/p${i}`);
    expect(pagesForBatch({}, [], many)).toHaveLength(20);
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
      if (calls === 1) throw new Error('503');
      return { json: { candidates: [] }, read: [], unread: [], cited: [] };
    });
    await expect(checkClaims({ ai: flaky, claims: [claim('c1')], body: '' })).resolves.toBeTruthy();
    const broken = research(async () => {
      throw new Error('down');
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

  it('splits the claims into batches of eight', () => {
    expect(batchesOf(Array.from({ length: 17 }, (_, i) => i)).map((b) => b.length)).toEqual([8, 8, 1]);
  });
});
