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
      'Allocation framework for unit-economics reporting with cost ownership, shared resource split rules, and monthly chargeback automation.',
    level: 'Standard',
  },
  {
    id: 4,
    icon: 'optimization',
    category: 'Automation',
    title: 'RI & Savings Plan Automation',
    slug: 'ri-savings-plan-automation',
    description:
      'Automation workflow for committed-use planning, purchase simulation, and policy-based guardrails to reduce avoidable spend.',
    level: 'Production',
  },
  {
    id: 5,
    icon: 'policy',
    category: 'Governance',
    title: 'Budget & Policy Framework',
    slug: 'budget-policy-framework',
    description:
      'Governance architecture tying budget thresholds to policy enforcement, alert routing, and escalation workflows by cost center.',
    level: 'Mission Critical',
  },
  {
    id: 6,
    icon: 'lightbulb',
    category: 'Optimization',
    title: 'Waste Identification & Alerts',
    slug: 'waste-identification-alerts',
    description:
      'Continuous anomaly and idle-resource detection pipeline with actionable alerts for compute, storage, and network waste classes.',
    level: 'Production',
  },
];
