/**
 * The AWS reference architectures this page renders whatever the content
 * API returns.
 *
 * WHY THIS IS ITS OWN FILE. These blueprints used to be declared inside
 * aws/ArchitecturePage.jsx, which made "can this page be empty?" a question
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
    icon: 'public',
    category: 'Networking',
    title: 'Global Load Balancing',
    slug: 'global-load-balancing',
    description:
      'High-availability routing with Global Accelerator, Route 53 and regional load balancers, with health checks and failover between regions.',
    level: '300',
  },
  {
    icon: 'rebase_edit',
    category: 'Disaster Recovery',
    title: 'Multi-Region DR',
    slug: 'multi-region-dr',
    description:
      'Active-Passive setup using RDS Aurora Global Database and S3 Cross-Region Replication for mission-critical apps.',
    level: '400',
  },
  {
    icon: 'hub',
    category: 'Containers',
    title: 'Container Orchestration',
    slug: 'container-orchestration',
    description:
      'Modern microservices deployment on ECS Fargate with automated scaling and service discovery.',
    level: '300',
  },
  {
    icon: 'api',
    category: 'Serverless',
    title: 'Serverless API',
    slug: 'serverless-api',
    description:
      'Cost-optimized event-driven backend using Lambda, API Gateway, and DynamoDB for massive scale.',
    level: '200',
  },
  {
    icon: 'database',
    category: 'Analytics',
    title: 'Data Lake Architecture',
    slug: 'data-lake',
    description:
      'Scalable data storage and analytics pipeline using S3, Glue, and Athena for serverless queries.',
    level: '300',
  },
  {
    icon: 'settings_input_component',
    category: 'Connectivity',
    title: 'Hybrid Connectivity',
    slug: 'hybrid-connectivity',
    description:
      'Secure enterprise connection via Direct Connect and Transit Gateway for hybrid cloud workloads.',
    level: '400',
  },
];
