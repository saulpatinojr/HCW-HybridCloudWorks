/**
 * The FinOps reference architectures this page renders whatever the content
 * API returns.
 *
 * WHY THIS IS ITS OWN FILE. These blueprints used to be declared inside
 * finops/ArchitecturePage.jsx, which made "can this page be empty?" a question
 * only a human reading JSX could answer — and the sitemap has to answer it at
 * build time. `/vmware/architecture-designs` was advertised while rendering
 * nothing (issue #373) precisely because the pre-render could not tell a
 * provider with hardcoded blueprints from one without.
 *
 * So the answer moves somewhere a build script can read it. `sitemapRoutes` in
 * frontend/scripts/prerender-routes.mjs imports every `architecture-blueprints.js`
 * under src/pages and counts what it exports; a provider whose module is empty
 * AND whose API count is zero has an empty page and loses its sitemap entry.
 * Nothing restates the count, so adding or removing a blueprint here is
 * immediately true for the sitemap as well as for the page.
 *
 * Plain data, no JSX and no `@/` imports, because that build script imports
 * this file directly in Node with no bundler and no alias resolution.
 */
export const staticBlueprints = [
  {
    id: 1,
    icon: 'trending_down',
    category: 'Cost Analysis',
    title: 'Multi-Cloud Cost Optimization',
    slug: 'multi-cloud-cost-optimization',
    description:
      'One cost table for AWS, Azure and Google Cloud, with the same columns and the same four tags, and a weekly list of what is idle or too large.',
    cost: 'About $20 a month',
    level: 'Production',
    featured: true,
  },
  {
    id: 2,
    icon: 'analytics',
    category: 'Reporting',
    title: 'Real-time Cost Dashboard',
    slug: 'real-time-cost-dashboard',
    description:
      'A dashboard with an estimate of what each team spends on Google Cloud, less than half an hour old, and the billed cost beside it when that arrives.',
    cost: 'About $150 a month',
    level: 'Production',
  },
  {
    id: 3,
    icon: 'calculate',
    category: 'Billing',
    title: 'Chargeback & Allocation',
    slug: 'chargeback-allocation',
    description:
      'Splits the cost of shared clusters, networks and logs between teams, by rules everybody can read, and turns each closed month into entries for finance.',
    level: 'Standard',
    cost: 'About $10 a month',
  },
  {
    id: 4,
    icon: 'optimization',
    category: 'Automation',
    title: 'RI & Savings Plan Automation',
    slug: 'ri-savings-plan-automation',
    description:
      'Works out which commitments fit your steady use on AWS, Azure and Google Cloud, and warns before one ends. It only proposes: a person approves and buys.',
    level: 'Production',
  },
  {
    id: 5,
    icon: 'policy',
    category: 'Governance',
    title: 'Budget & Policy Framework',
    slug: 'budget-policy-framework',
    description:
      'Budgets for the billing account, folders, cost centers and projects, with alerts for each owner and automatic limits in sandboxes only.',
    level: 'Mission Critical',
  },
  {
    id: 6,
    icon: 'lightbulb',
    category: 'Optimization',
    title: 'Waste Identification & Alerts',
    slug: 'waste-identification-alerts',
    description:
      'A daily look for disks, addresses and machines that nobody uses in AWS, Azure and Google Cloud, with a weekly question to each owner.',
    level: 'Production',
    cost: 'About $30 a month',
  },
];
