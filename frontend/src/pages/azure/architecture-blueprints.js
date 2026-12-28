/**
 * The Azure reference architectures this page renders whatever the content
 * API returns.
 *
 * WHY THIS IS ITS OWN FILE. These blueprints used to be declared inside
 * azure/ArchitecturePage.jsx, which made "can this page be empty?" a question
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
    icon: 'shield_lock',
    category: 'Security',
    title: 'Secure 2-Tier Application on Azure',
    slug: 'secure-2-tier-azure',
    description:
      'A simple, secure and scalable two-tier web and data architecture on Azure using Application Gateway with WAF, segmented VNet subnets with NSGs, and Private Link to Azure SQL.',
    level: '300',
    cost: 'About $1,220 a month',
  },
  {
    icon: 'hub',
    category: 'Networking',
    title: 'Enterprise Hub-and-Spoke Landing Zone',
    slug: 'enterprise-hub-spoke-landing-zone',
    description:
      'Reference architecture for centralized connectivity, policy-driven segmentation, and shared security services across enterprise subscriptions.',
    level: '400',
    cost: 'About $1,680 a month',
  },
  {
    icon: 'cloud_sync',
    category: 'Migration',
    title: 'Azure VMware Estate Migration',
    slug: 'azure-vmware-estate-migration',
    description:
      'Phased migration of VMware and Hyper-V machines to Azure virtual machines, with dependency mapping, test runs and backup.',
    level: '200',
    cost: 'About $2,150 a month',
  },
  {
    icon: 'monitoring',
    category: 'FinOps',
    title: 'FinOps Guardrails for Azure Subscriptions',
    slug: 'finops-guardrails-azure',
    description:
      'Policy and budget-control pattern with Cost Management exports, Azure Policy enforcement, and automated anomaly alerts.',
    level: '300',
  },
  {
    icon: 'database',
    category: 'Database',
    title: 'Global Data Tier with Cosmos DB + SQL',
    slug: 'global-data-tier-cosmos-sql',
    description:
      'Multi-region data architecture combining Cosmos DB and Azure SQL with geo-replication and tunable consistency.',
    level: '400',
    cost: 'About $1,370 a month',
  },
  {
    icon: 'security',
    category: 'Security',
    title: 'Zero Trust Identity Control Plane',
    slug: 'zero-trust-identity-control-plane',
    description:
      'Identity-first architecture using Entra ID, Conditional Access, PIM, and Defender for Cloud to enforce least privilege at scale.',
    level: '300',
    cost: 'About $540 a month',
  },
  {
    icon: 'api',
    category: 'Serverless',
    title: 'Event-Driven Serverless Integration Mesh',
    slug: 'event-driven-serverless-mesh',
    description:
      'Serverless integration pattern based on Event Grid, Functions, and Service Bus for near real-time distributed workflows.',
    level: '200',
    cost: 'About $40 a month',
  },
];
