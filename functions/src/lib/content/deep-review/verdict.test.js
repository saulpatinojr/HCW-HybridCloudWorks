import { describe, it, expect } from 'vitest';
import { claimFindings, orderFindings, summarize, verdictFor } from './verdict.js';

const f = (severity, blocking = false) => ({ severity, blocking, area: 'voice', issue: 'x' });

describe('the verdict', () => {
  it('is CHANGES_REQUIRED with any blocking finding, SIGN_OFF_WITH_FIXES with any other, SIGN_OFF with notes only', () => {
    expect(verdictFor([f('high', true), f('low')])).toBe('CHANGES_REQUIRED');
    expect(verdictFor([f('low')])).toBe('SIGN_OFF_WITH_FIXES');
    expect(verdictFor([f('note')])).toBe('SIGN_OFF');
    expect(verdictFor([])).toBe('SIGN_OFF');
  });

  it('turns each contradicted claim into a blocking finding with its source', () => {
    const out = claimFindings([
      { status: 'incorrect', claim: 'Every request alerts.', evidence: 'once per threshold', correction: 'One alert per threshold.', source: 'https://learn.microsoft.com/x', location: 'Section “Alerts”, paragraph 2' },
      { status: 'verified' },
    ]);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ severity: 'high', blocking: true, source: 'https://learn.microsoft.com/x', location: 'Section “Alerts”, paragraph 2' });
  });

  it('says so when more than a quarter of the factual claims are unconfirmed', () => {
    const claims = [{ status: 'unverified' }, { status: 'verified' }, { status: 'verified' }, { status: 'opinion' }];
    expect(claimFindings(claims)[0].issue).toMatch(/^1 of 3 factual claims/);
    expect(claimFindings([{ status: 'unverified' }, ...Array(3).fill({ status: 'verified' })])).toEqual([]);
  });

  it('orders by severity, blocking first, and numbers the findings', () => {
    const ordered = orderFindings([f('low'), f('high'), f('high', true), f('note')]);
    expect(ordered.map((x) => [x.id, x.severity, x.blocking])).toEqual([
      ['f1', 'high', true],
      ['f2', 'high', false],
      ['f3', 'low', false],
      ['f4', 'note', false],
    ]);
  });

  it('counts claims and findings', () => {
    expect(summarize([{ status: 'verified' }, { status: 'incorrect' }], [f('high', true), f('medium')])).toMatchObject({
      claims: 2,
      verified: 1,
      incorrect: 1,
      blocking: 1,
      findings: { high: 1, medium: 1, low: 0, note: 0 },
    });
  });
});
