/** The two model passes' prompts and the cleaning of what they return. */
import { describe, it, expect, vi } from 'vitest';
import { ARTICLE_CLOSE, ARTICLE_OPEN } from '../../ai/prompt-fence.js';
import { CLAIMS_SYSTEM_PROMPT, MAX_CLAIMS, buildClaimsPrompt, extractClaims, normalizeClaims } from './claims.js';
import { buildEditorialPrompt, editorialSystemPrompt, normalizeEditorial, reviewEditorial } from './editorial.js';

const BODY = '## Alerts\n\nEvery request over the threshold fires another alert.\n\n## TL;DR :)\n\nDone.';

describe('the claim pass', () => {
  it('fences the draft and names the feature', async () => {
    const ai = { generateJsonResponse: vi.fn(async () => ({ claims: [] })) };
    await extractClaims({ ai, text: { title: 'T', subtitle: '', body: BODY } });
    const call = ai.generateJsonResponse.mock.calls[0][0];
    expect(call).toMatchObject({ feature: 'deepReview', systemPrompt: CLAIMS_SYSTEM_PROMPT });
    expect(call.prompt.indexOf(ARTICLE_OPEN)).toBeLessThan(call.prompt.indexOf('Every request'));
    expect(call.prompt.trim().endsWith(ARTICLE_CLOSE)).toBe(true);
  });

  it('keeps known kinds, locates each quote, numbers the claims and caps the list', () => {
    const { claims } = normalizeClaims(
      { claims: [{ quote: 'fires another alert', claim: 'Alerts repeat.', kind: 'fact' }, { quote: 'not in it', claim: 'x', kind: 'weird' }, null, {}] },
      BODY
    );
    expect(claims).toEqual([
      expect.objectContaining({ id: 'c1', kind: 'fact', location: 'Section “Alerts”, paragraph 1' }),
      expect.objectContaining({ id: 'c2', kind: 'fact', location: null }),
    ]);
    const many = { claims: Array.from({ length: MAX_CLAIMS + 5 }, (_, i) => ({ claim: `c${i}` })) };
    expect(normalizeClaims(many, BODY)).toMatchObject({ truncated: true, claims: expect.any(Array) });
    expect(normalizeClaims(many, BODY).claims).toHaveLength(MAX_CLAIMS);
  });

  it('fails the review, never passes it, when the answer has no list or finds nothing in a real draft', () => {
    expect(() => normalizeClaims('nonsense', BODY)).toThrow(/without a list of claims/);
    expect(() => normalizeClaims({}, BODY)).toThrow(/without a list of claims/);
    const long = `## A\n\n${'word '.repeat(200)}`;
    expect(() => normalizeClaims({ claims: [] }, long)).toThrow(/found nothing to check in a draft of/);
    // A short body may honestly have nothing to check.
    expect(normalizeClaims({ claims: [] }, BODY).claims).toEqual([]);
    expect(() => normalizeEditorial({}, BODY)).toThrow(/without a list of findings/);
    expect(normalizeEditorial({ findings: [] }, BODY)).toEqual([]);
  });
});

describe('the editorial pass', () => {
  it('gives the reviewer the writing guide and tells it not to judge facts', async () => {
    const ai = { generateJsonResponse: vi.fn(async () => ({ findings: [] })) };
    await reviewEditorial({ ai, text: { title: 'T', subtitle: '', body: BODY } });
    const call = ai.generateJsonResponse.mock.calls[0][0];
    expect(call.systemPrompt).toMatch(/Do NOT judge whether a technical fact is true/);
    expect(call.systemPrompt).toMatch(/TL;DR :\)/);
    expect(call.feature).toBe('deepReview');
    expect(editorialSystemPrompt()).toContain(ARTICLE_OPEN);
  });

  it('lets only a high finding block, and locates each one', () => {
    const out = normalizeEditorial(
      {
        findings: [
          { severity: 'low', area: 'voice', quote: 'fires another alert', issue: 'meh', blocking: true },
          { severity: 'high', area: 'code', quote: 'nowhere', issue: 'broken', blocking: true },
          { severity: 'bogus', issue: 'x' },
          { severity: 'high', issue: '' },
        ],
      },
      BODY
    );
    expect(out.map((f) => [f.severity, f.blocking, f.location])).toEqual([
      ['low', false, 'Section “Alerts”, paragraph 1'],
      ['high', true, 'Quoted passage not found in the draft'],
      ['low', false, 'Whole post'],
    ]);
  });

  it('builds the message with the draft fenced', () => {
    const prompt = buildEditorialPrompt({ title: 'T', body: 'B' });
    expect(prompt).toContain(ARTICLE_OPEN);
    expect(buildClaimsPrompt({ title: 'T', body: 'B' })).toContain(ARTICLE_CLOSE);
  });
});
