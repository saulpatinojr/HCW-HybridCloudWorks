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

/** The same, for a file that builds in an AWS account. */
export const AWS_TERRAFORM_CHECKED = TERRAFORM_CHECKED.replace('a subscription', 'an AWS account');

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

/** Where AWS prices are read from: its public price list. */
export const AWS_PRICES = Object.freeze({
  label: 'AWS Price List',
  url: 'https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/price-changes.html',
});

/**
 * Lines of the AWS Well-Architected Framework, one function for each pillar. A
 * line is one of its questions, such as SEC05 "How do you protect your network
 * resources?", so `n` is the number of the question. The page is that
 * question's own, and lists the best practices under it.
 */
const awsLine = (pillar, prefix) => (n, title, result, why) => {
  const code = `${prefix}${String(n).padStart(2, '0')}`;
  return {
    pillar,
    code,
    title,
    url: `https://docs.aws.amazon.com/wellarchitected/latest/framework/${code.toLowerCase()}.html`,
    result,
    why,
  };
};
export const ops = awsLine('operationalExcellence', 'OPS');
export const sec = awsLine('security', 'SEC');
export const rel = awsLine('reliability', 'REL');
export const perf = awsLine('performanceEfficiency', 'PERF');
export const costs = awsLine('costOptimization', 'COST');
export const sus = awsLine('sustainability', 'SUS');

/** An assessment against those questions, as they stood on `checkedOn`. */
export const awsAssessment = (checkedOn, checklist) => ({
  provider: 'aws',
  checkedOn,
  checklistLength: {
    operationalExcellence: 7,
    security: 11,
    reliability: 13,
    performanceEfficiency: 5,
    costOptimization: 10,
    sustainability: 4,
  },
  checklist,
});
