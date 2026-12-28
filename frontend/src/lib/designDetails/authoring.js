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

/** The same, for a file that builds in a Google Cloud project. */
export const GCP_TERRAFORM_CHECKED = TERRAFORM_CHECKED.replace(
  'a subscription',
  'a Google Cloud project'
);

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

/** Where Google Cloud prices are read from: its public list of SKUs. */
export const GCP_PRICES = Object.freeze({
  label: 'Google Cloud SKU prices',
  url: 'https://cloud.google.com/skus',
});

const GOOGLE_FRAMEWORK = 'https://docs.cloud.google.com/architecture/framework';

/**
 * The principles of the Google Cloud Well-Architected Framework, in Google's
 * order and in its own words, with the page of each. Read on 2026-12-28.
 */
const GOOGLE_PRINCIPLES = {
  operationalExcellence: [
    'operational-excellence',
    [
      'Ensure operational readiness and performance using CloudOps',
      'operational-readiness-and-performance-using-cloudops',
    ],
    ['Manage incidents and problems', 'manage-incidents-and-problems'],
    ['Manage and optimize cloud resources', 'manage-and-optimize-cloud-resources'],
    ['Automate and manage change', 'automate-and-manage-change'],
    ['Continuously improve and innovate', 'continuously-improve-and-innovate'],
  ],
  securityPrivacyCompliance: [
    'security',
    ['Implement security by design', 'implement-security-by-design'],
    ['Implement zero trust', 'implement-zero-trust'],
    ['Implement shift-left security', 'implement-shift-left-security'],
    ['Implement preemptive cyber defense', 'implement-preemptive-cyber-defense'],
    ['Use AI securely and responsibly', 'use-ai-securely-and-responsibly'],
    ['Use AI for security', 'use-ai-for-security'],
    [
      'Meet regulatory, compliance, and privacy needs',
      'meet-regulatory-compliance-and-privacy-needs',
    ],
  ],
  reliability: [
    'reliability',
    [
      'Define reliability based on user-experience goals',
      'define-reliability-based-on-user-experience-goals',
    ],
    ['Set realistic targets for reliability', 'set-targets'],
    [
      'Build highly available systems through resource redundancy',
      'build-highly-available-systems',
    ],
    ['Take advantage of horizontal scalability', 'horizontal-scalability'],
    ['Detect potential failures by using observability', 'observability'],
    ['Design for graceful degradation', 'graceful-degradation'],
    ['Perform testing for recovery from failures', 'perform-testing-for-recovery-from-failures'],
    ['Perform testing for recovery from data loss', 'perform-testing-for-recovery-from-data-loss'],
    ['Conduct thorough postmortems', 'conduct-postmortems'],
  ],
  costOptimization: [
    'cost-optimization',
    ['Align cloud spending with business value', 'align-cloud-spending-business-value'],
    ['Foster a culture of cost awareness', 'foster-culture-cost-awareness'],
    ['Optimize resource usage', 'optimize-resource-usage'],
    ['Optimize continuously', 'optimize-continuously'],
  ],
  performanceOptimization: [
    'performance-optimization',
    ['Plan resource allocation', 'plan-resource-allocation'],
    ['Take advantage of elasticity', 'elasticity'],
    ['Promote modular design', 'promote-modular-design'],
    [
      'Continuously monitor and improve performance',
      'continuously-monitor-and-improve-performance',
    ],
  ],
  sustainability: [
    'sustainability',
    ['Use regions that consume low-carbon energy', 'low-carbon-regions'],
    ['Optimize AI and ML workloads for energy efficiency', 'ai-ml-energy-efficiency'],
    ['Optimize resource usage for sustainability', 'optimize-resource-usage'],
    ['Develop energy-efficient software', 'energy-efficient-software'],
    ['Optimize data and storage for sustainability', 'optimize-storage'],
    ['Continuously measure and improve sustainability', 'continuously-measure-improve'],
    ['Promote a culture of sustainability', 'culture'],
    ['Align sustainability practices with industry guidelines', 'industry-guidelines'],
  ],
};

/** One principle, by its place in Google's list: how the design does, and why. */
const googleLine = (pillar) => (n, result, why) => {
  const [section, ...principles] = GOOGLE_PRINCIPLES[pillar];
  const [title, page] = principles[n - 1];
  return {
    pillar,
    code: `Principle ${n}:`,
    title,
    url: `${GOOGLE_FRAMEWORK}/${section}/${page}`,
    result,
    why,
  };
};
export const gOperations = googleLine('operationalExcellence');
export const gSecurity = googleLine('securityPrivacyCompliance');
export const gReliability = googleLine('reliability');
export const gCost = googleLine('costOptimization');
export const gPerformance = googleLine('performanceOptimization');
export const gSustainability = googleLine('sustainability');

/** An assessment against those principles, as they stood on `checkedOn`. */
export const gcpAssessment = (checkedOn, checklist) => ({
  provider: 'gcp',
  checkedOn,
  checklistLength: Object.fromEntries(
    Object.entries(GOOGLE_PRINCIPLES).map(([pillar, [, ...list]]) => [pillar, list.length])
  ),
  checklist,
});

/**
 * The capabilities of the FinOps Framework by domain, in the FinOps
 * Foundation's order, with the last part of each one's address. Read on
 * 2026-12-28.
 */
const FINOPS_CAPABILITIES = {
  understandUsageCost: {
    'data-ingestion': 'Data Ingestion',
    allocation: 'Allocation',
    'reporting-analytics': 'Reporting & Analytics',
    'anomaly-management': 'Anomaly Management',
  },
  quantifyBusinessValue: {
    'planning-estimating': 'Planning & Estimating',
    forecasting: 'Forecasting',
    budgeting: 'Budgeting',
    'kpis-benchmarking': 'KPIs & Benchmarking',
    'unit-economics': 'Unit Economics',
  },
  optimizeUsageCost: {
    'architecting-workload-placement': 'Architecting & Workload Placement',
    'usage-optimization': 'Usage Optimization',
    'rate-optimization': 'Rate Optimization',
    'licensing-saas': 'Licensing & SaaS',
    sustainability: 'Sustainability',
  },
  manageFinopsPractice: {
    'executive-strategy-alignment': 'Executive Strategy Alignment',
    'finops-practice-operations': 'FinOps Practice Operations',
    'governance-policy-risk': 'Governance, Policy & Risk',
    'finops-education-enablement': 'FinOps Education & Enablement',
    'invoicing-chargeback': 'Invoicing & Chargeback',
    'finops-assessment': 'FinOps Assessment',
    'automation-tools-services': 'Automation, Tools & Services',
    'intersecting-disciplines': 'Intersecting Disciplines',
  },
};

/** One capability, by its address: how far the design brings it, and why. */
export const capability = (page, result, why) => {
  const [pillar, list] = Object.entries(FINOPS_CAPABILITIES).find(([, pages]) => page in pages);
  return {
    pillar,
    code: '',
    title: list[page],
    url: `https://www.finops.org/framework/capabilities/${page}/`,
    result,
    why,
  };
};

/** An assessment against those capabilities, as they stood on `checkedOn`. */
export const finopsAssessment = (checkedOn, checklist) => ({
  provider: 'finops',
  checkedOn,
  checklistLength: Object.fromEntries(
    Object.entries(FINOPS_CAPABILITIES).map(([domain, pages]) => [
      domain,
      Object.keys(pages).length,
    ])
  ),
  checklist,
});
