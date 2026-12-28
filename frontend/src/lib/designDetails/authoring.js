/**
 * What every `details.js` of a design is written with, so each one holds only
 * its own facts. How to write one: docs/content/design-details.md.
 */

/** Hours in a month, as the providers' own calculators count them. */
export const HOURS = 730;

/** `/diagrams/icons/<provider>/<name>.svg`, for the services of one provider. */
export const iconsOf = (provider) => (name) => `/diagrams/icons/${provider}/${name}.svg`;

/**
 * What was done with a design's main.tf, and what was not. The first half is
 * the job in .github/workflows/design-terraform.yml.
 */
export const TERRAFORM_CHECKED =
  'Every change to this file goes through terraform fmt and terraform validate, which check its form and its names. It has not been applied to a subscription, so read the plan before you say yes to it.';

/** One line of the monthly cost: how many, of what, at what price. */
export const costLine = (label, quantity, unit, unitPrice, note = '') => ({
  label,
  quantity,
  unit,
  unitPrice,
  note,
});

/** Where every Azure price is read from. */
export const AZURE_PRICES = Object.freeze({
  label: 'Azure Retail Prices',
  url: 'https://learn.microsoft.com/en-us/rest/api/cost-management/retail-prices/azure-retail-prices',
});

/**
 * Lines of Microsoft's own review checklist, one function for each pillar. A
 * line has its code, its page under `well-architected/`, what it asks in a few
 * words, how the design does (`met`, `partly` or `open`), and why. The rest of
 * the checklist is about how a team works (training, tests, on-call), so it is
 * counted in the length and not scored.
 */
const azureLine = (pillar) => (code, page, title, result, why) => ({
  pillar,
  code,
  title,
  url: `https://learn.microsoft.com/en-us/azure/well-architected/${page}`,
  result,
  why,
});
export const reliability = azureLine('reliability');
export const security = azureLine('security');
export const cost = azureLine('costOptimization');
export const operations = azureLine('operationalExcellence');
export const performance = azureLine('performanceEfficiency');

/** An assessment against that checklist, as it stood on `checkedOn`. */
export const azureAssessment = (checkedOn, checklist) => ({
  provider: 'azure',
  checkedOn,
  checklistLength: {
    reliability: 10,
    security: 12,
    costOptimization: 14,
    operationalExcellence: 11,
    performanceEfficiency: 12,
  },
  checklist,
});
