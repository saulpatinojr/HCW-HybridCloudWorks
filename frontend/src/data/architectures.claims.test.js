/**
 * What the design pages may say in numbers. A price is public under the
 * owner's name, so each one gives the page it was read on and the day. Nothing
 * else in a design states a cost, a score or a recovery time without a source.
 */
import { describe, expect, it } from 'vitest';
import { architecturesByProvider } from './architectures';
import { hasDesignDetails } from './designDetails';

const PRICE = /\$\d/;
const designs = Object.entries(architecturesByProvider).flatMap(([provider, catalogue]) =>
  Object.entries(catalogue).map(([slug, design]) => ({
    id: `${provider}/${slug}`,
    design,
    itemized: hasDesignDetails(provider, slug),
  }))
);

describe.each(designs)('the claims of $id', ({ design, itemized }) => {
  it('gives a provider page and a day for every price in a cost trap', () => {
    for (const { trap, mitigation, source } of design.finopsCostTraps) {
      if (!PRICE.test(`${trap} ${mitigation}`)) continue;
      expect(source, trap).toBeDefined();
      expect(source.url).toMatch(
        /^https:\/\/(azure\.microsoft\.com|aws\.amazon\.com|cloud\.google\.com|chromeenterprise\.google)\//
      );
      expect(source.readOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  it('carries no score, and no monthly cost without the list behind it', () => {
    // Both come from `designDetails`, line by line, or not at all.
    if (!itemized) expect(design.estimatedCost).toBeUndefined();
    expect(design.waf).toBeUndefined();
  });

  it('says how it works in full sentences', () => {
    for (const step of design.howItWorks) expect(step).toMatch(/^[A-Z].{30,}\.$/);
  });
});
