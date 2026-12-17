import { describe, it, expect } from 'vitest';
import { sourcedPassRate } from './certPassRate';

describe('sourcedPassRate', () => {
  it('gives the rate and its source when both are recorded', () => {
    expect(
      sourcedPassRate({ successRate: ' 71% ', successRateSource: 'https://example.com/report' })
    ).toEqual({ rate: '71%', source: 'https://example.com/report' });
  });

  it.each([
    ['a rate with no source', { successRate: '71%' }],
    [
      'a rate whose source is not a web address',
      { successRate: '71%', successRateSource: 'a forum post' },
    ],
    ['a source with no rate', { successRate: null, successRateSource: 'https://example.com' }],
    ['no certification', undefined],
  ])('gives nothing for %s', (_label, cert) => {
    expect(sourcedPassRate(cert)).toBeNull();
  });
});
