// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  ASSESSABLE_PROVIDERS,
  WELL_ARCHITECTED,
  assessmentName,
  getFramework,
  getPillarIds,
  isPillarOfProvider,
} from './wellArchitectedPillars';

/**
 * These are published vendor frameworks, read off the vendors' own docs; each
 * set carries the day it was last checked (`checkedOn`). The counts are asserted because they are the thing most likely to
 * be "corrected" from memory into something wrong — AWS and Google both have
 * six while Azure has five, and Google's set is not a renamed Azure set.
 *
 * A wrong pillar here is not a cosmetic bug. It publishes a score against a
 * pillar a vendor does not define, on a page whose whole claim is that it
 * measures against the official framework.
 */
describe('Well-Architected pillar sets', () => {
  it.each([
    ['aws', 6],
    ['azure', 5],
    ['gcp', 6],
  ])('%s has %i pillars, per the vendor documentation', (provider, count) => {
    expect(getPillarIds(provider)).toHaveLength(count);
  });

  it('does not give Azure a Sustainability pillar', () => {
    // The single most likely wrong "fix": AWS and GCP have it, Azure does not.
    expect(isPillarOfProvider('azure', 'sustainability')).toBe(false);
    expect(isPillarOfProvider('aws', 'sustainability')).toBe(true);
    expect(isPillarOfProvider('gcp', 'sustainability')).toBe(true);
  });

  it("keeps Google's own pillar names rather than normalising them to AWS's", () => {
    // Normalising these would make the radar comparable and the label wrong.
    expect(getPillarIds('gcp')).toContain('securityPrivacyCompliance');
    expect(getPillarIds('gcp')).toContain('performanceOptimization');
    expect(getPillarIds('gcp')).not.toContain('performanceEfficiency');
    expect(getPillarIds('aws')).toContain('performanceEfficiency');
  });

  it('excludes VMware, whose framework is lifecycle phases not quality attributes', () => {
    // Plan / Build / Secure / Modernize / Operate cannot share a radar with
    // Reliability / Security / Cost. Absence here is the decision, so it is
    // pinned — adding VMware silently would be the regression.
    expect(getFramework('vmware')).toBeNull();
    expect(ASSESSABLE_PROVIDERS).not.toContain('vmware');
  });

  it('carries a framework URL on every provider, so a score is attributable', () => {
    for (const provider of ASSESSABLE_PROVIDERS) {
      const framework = getFramework(provider);
      expect(framework.frameworkUrl, provider).toMatch(/^https:\/\//);
      expect(framework.frameworkName, provider).toBeTruthy();
    }
  });

  // The Frameworks page shows each set with where it was read and when
  // (lib/frameworkComparison.js). A set without both is not shown there, so
  // a set added here without them fails this test, not the page.
  it('says where each set was read and the day that page was checked', () => {
    for (const provider of [...ASSESSABLE_PROVIDERS, 'finops']) {
      const { sourceUrl, checkedOn } = getFramework(provider);
      expect(sourceUrl, `${provider} sourceUrl`).toMatch(/^https:\/\/[^\s/]+\.[a-z]+\/\S*$/);
      expect(new URL(sourceUrl).protocol, provider).toBe('https:');
      expect(checkedOn, `${provider} checkedOn`).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      // A real day, and not one that has not happened yet.
      const day = new Date(`${checkedOn}T00:00:00Z`);
      expect(day.toISOString().slice(0, 10), provider).toBe(checkedOn);
      expect(day.getTime(), `${provider} checkedOn is in the future`).toBeLessThanOrEqual(
        Date.now()
      );
    }
  });

  it('reads each source from the vendor’s own documentation site', () => {
    const hosts = {
      aws: 'docs.aws.amazon.com',
      azure: 'learn.microsoft.com',
      gcp: 'docs.cloud.google.com',
      finops: 'www.finops.org',
    };
    for (const provider of Object.keys(hosts)) {
      const framework = getFramework(provider);
      for (const address of [
        framework.sourceUrl,
        framework.frameworkUrl,
        ...framework.pillars.map((pillar) => pillar.docUrl),
      ]) {
        expect(new URL(address).hostname, `${provider}: ${address}`).toBe(hosts[provider]);
      }
    }
  });

  it('gives every pillar a stable id, a label and a doc link', () => {
    for (const provider of ASSESSABLE_PROVIDERS) {
      for (const pillar of WELL_ARCHITECTED[provider].pillars) {
        expect(pillar.id, `${provider} pillar id`).toMatch(/^[a-z][A-Za-z]+$/);
        expect(pillar.label, `${provider}/${pillar.id} label`).toBeTruthy();
        expect(pillar.docUrl, `${provider}/${pillar.id} docUrl`).toMatch(/^https:\/\//);
      }
    }
  });

  it('has no duplicate pillar ids within a provider', () => {
    for (const provider of ASSESSABLE_PROVIDERS) {
      const ids = getPillarIds(provider);
      expect(new Set(ids).size, provider).toBe(ids.length);
    }
  });

  it('holds a FinOps design against the FinOps Framework, and not against a cloud', () => {
    expect(getFramework('finops').pillars.map(({ label }) => label)).toEqual([
      'Understand Usage & Cost',
      'Quantify Business Value',
      'Optimize Usage & Cost',
      'Manage the FinOps Practice',
    ]);
    expect(ASSESSABLE_PROVIDERS).not.toContain('finops');
    expect(assessmentName('finops')).toBe('FinOps Framework');
    expect(assessmentName('gcp')).toBe('Well-Architected');
  });

  it('resolves case-insensitively and returns null for an unknown provider', () => {
    expect(getFramework('AWS')?.provider).toBe('aws');
    expect(getFramework('terraform')).toBeNull();
    expect(getPillarIds('terraform')).toEqual([]);
    expect(isPillarOfProvider('terraform', 'security')).toBe(false);
  });
});
