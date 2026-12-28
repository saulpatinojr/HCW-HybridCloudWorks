/**
 * The deep dive of each design, held to its page and to its own Terraform.
 *
 * Scores and prices are public claims, so each needs something a reader can
 * check: a page of the vendor's, a day, a price for one unit. These say so
 * when a claim loses its ground, or when two places that give the same number
 * stop agreeing.
 */
import { describe, expect, it } from 'vitest';
import { architecturesByProvider } from '../architectures';
import { staticBlueprints as awsCards } from '@/pages/aws/architecture-blueprints';
import { staticBlueprints as azureCards } from '@/pages/azure/architecture-blueprints';
import { staticBlueprints as finopsCards } from '@/pages/finops/architecture-blueprints';
import { staticBlueprints as gcpCards } from '@/pages/gcp/architecture-blueprints';
import { scoreChecklist } from '@/lib/designDetails/checklistScore';
import { monthlyTotal, roundedTotal } from '@/lib/designDetails/monthlyCost';
import { DETAILED_DESIGNS, hasDesignDetails, loadDesignDetails } from './index';

// The names alone; nothing is loaded.
const ICONS = Object.keys(import.meta.glob('/public/diagrams/icons/**/*.svg'));
const CARDS = { aws: awsCards, azure: azureCards, finops: finopsCards, gcp: gcpCards };
const DAY = /^\d{4}-\d{2}-\d{2}$/;
// The provider's own documentation. A FinOps design uses services of several
// clouds, and is held against the framework of the FinOps Foundation.
const AWS_DOCS = /^https:\/\/docs\.aws\.amazon\.com\//;
const AZURE_DOCS = /^https:\/\/learn\.microsoft\.com\/en-us\//;
const GOOGLE_DOCS = /^https:\/\/docs\.cloud\.google\.com\//;
const SERVICE_DOCS = {
  aws: [AWS_DOCS],
  azure: [AZURE_DOCS],
  gcp: [GOOGLE_DOCS],
  finops: [AWS_DOCS, AZURE_DOCS, GOOGLE_DOCS],
};
const FRAMEWORK_DOCS = {
  aws: AWS_DOCS,
  azure: AZURE_DOCS,
  gcp: GOOGLE_DOCS,
  finops: /^https:\/\/www\.finops\.org\/framework\/capabilities\//,
};

describe('design details', () => {
  it('has none for a design that is not there, or a name that is not a provider', async () => {
    expect(hasDesignDetails('azure', 'no-such-design')).toBe(false);
    expect(hasDesignDetails('constructor', 'name')).toBe(false);
    expect(await loadDesignDetails('azure', 'no-such-design')).toBeNull();
  });

  it('finds them for every design', () => {
    const designs = Object.entries(architecturesByProvider).flatMap(([provider, catalogue]) =>
      Object.keys(catalogue).map((slug) => `${provider}/${slug}`)
    );
    expect(DETAILED_DESIGNS.map(({ provider, slug }) => `${provider}/${slug}`).sort()).toEqual(
      designs.sort()
    );
  });
});

describe.each(DETAILED_DESIGNS)('the details of $provider/$slug', ({ provider, slug }) => {
  const design = architecturesByProvider[provider]?.[slug];
  const load = () => loadDesignDetails(provider, slug);

  it('has a section for each service the page names, in the same order', async () => {
    const { serviceDetails } = await load();
    expect(serviceDetails.map(({ name }) => name)).toEqual(
      design.keyServices.map(({ name }) => name)
    );
    expect(new Set(serviceDetails.map(({ id }) => id)).size).toBe(serviceDetails.length);
    serviceDetails.forEach((service, i) => {
      expect(service.icon, service.name).toBe(design.keyServices[i].picture);
      expect(ICONS, service.name).toContain(`/public${service.icon}`);
      expect(service.summary.length, service.name).toBeGreaterThan(40);
      expect(service.settings.length, service.name).toBeGreaterThan(1);
      expect(
        SERVICE_DOCS[provider].some((pages) => pages.test(service.docs.url)),
        service.docs.url
      ).toBe(true);
      for (const step of service.steps) {
        expect(step).toBeGreaterThan(0);
        expect(step).toBeLessThanOrEqual(design.howItWorks.length);
      }
    });
  });

  it('gives every mark a reason, a page of the vendor and a day', async () => {
    const { waf } = await load();
    expect(waf.provider).toBe(provider);
    expect(waf.checkedOn).toMatch(DAY);
    const { pillars } = scoreChecklist(waf);
    // Every line sits under a pillar the vendor has, so none is dropped unseen.
    expect(pillars.flatMap(({ lines }) => lines)).toHaveLength(waf.checklist.length);
    const names = waf.checklist.map(({ pillar, code, title }) => `${pillar} ${code} ${title}`);
    expect(new Set(names).size).toBe(waf.checklist.length);
    for (const entry of waf.checklist) {
      expect(['met', 'partly', 'open'], entry.code).toContain(entry.result);
      expect(entry.url, entry.code).toMatch(FRAMEWORK_DOCS[provider]);
      expect(entry.why.length, entry.code).toBeGreaterThan(20);
    }
    for (const { id, lines, checklistLength } of pillars) {
      expect(lines.length, id).toBeLessThanOrEqual(checklistLength);
    }
  });

  it('adds up to the cost the page, its card and its budget give', async () => {
    const { costAnalysis, terraformCode, leftOut } = await load();
    const card = CARDS[provider].find((entry) => entry.slug === slug);
    if (!costAnalysis) {
      // A part that cannot be written honestly is left off, and the reader is told why.
      expect(leftOut.cost.length).toBeGreaterThan(40);
      expect(design.estimatedCost).toBeUndefined();
      expect(card.cost).toBeUndefined();
      return;
    }
    const { lines, checkedOn, source, region } = costAnalysis;
    expect(checkedOn).toMatch(DAY);
    expect(source.url).toMatch(/^https:/);
    expect(region).not.toBe('');
    for (const line of lines) {
      expect(line.quantity, line.label).toBeGreaterThan(0);
      expect(line.unitPrice, line.label).toBeGreaterThan(0);
    }
    const headline = `About ${roundedTotal(lines)} a month`;
    expect(design.estimatedCost).toBe(headline);
    expect(design.outcome.join(' ')).toContain(roundedTotal(lines));
    expect(card.cost).toBe(headline);
    if (!terraformCode) return;
    // The budget leaves some room, and not so much that it never speaks up.
    const budget = Number(
      /variable "monthly_budget_usd"[\s\S]*?default\s+=\s+(\d+)/.exec(terraformCode)?.[1]
    );
    expect(budget).toBeGreaterThan(monthlyTotal(lines));
    expect(budget).toBeLessThan(monthlyTotal(lines) * 1.2);
  });

  it('says that its Terraform was checked and not run, and how to run it', async () => {
    const { terraformCode, terraformChecked, deploymentSteps, leftOut } = await load();
    expect(deploymentSteps.length).toBeGreaterThan(2);
    if (!terraformCode) {
      expect(leftOut.terraform.length).toBeGreaterThan(40);
      return;
    }
    expect(terraformCode).toMatch(/required_providers/);
    expect(terraformChecked).toMatch(/terraform validate/);
    expect(terraformChecked).toMatch(/has not been applied/);
    // The browser lab takes at most this much at once.
    expect(new TextEncoder().encode(terraformCode).length).toBeLessThan(64 * 1024);
  });
});
