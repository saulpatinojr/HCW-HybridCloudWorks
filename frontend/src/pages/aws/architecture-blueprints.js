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
/** A design's address and icon, how deep it goes, and its words on the list. */
const design = (slug, icon, level, words) => ({ slug, icon, level, ...words });

export const staticBlueprints = [
  design('global-load-balancing', 'public', '300', {
    category: 'Networking',
    title: 'Global Load Balancing',
    description:
      'High-availability routing with Global Accelerator, Route 53 and regional load balancers, with health checks and failover between regions.',
    cost: 'About $240 a month',
  }),
  design('multi-region-dr', 'rebase_edit', '400', {
    category: 'Disaster Recovery',
    title: 'Multi-Region DR',
    description:
      'A small standby region with a live copy of the data, using Aurora Global Database and S3 Cross-Region Replication.',
    cost: 'About $450 a month',
  }),
  design('container-orchestration', 'hub', '300', {
    category: 'Containers',
    title: 'Container Orchestration',
    description:
      'Two services on Amazon ECS and AWS Fargate that find each other by name, scale by themselves and have no way out to the internet.',
    cost: 'About $160 a month',
  }),
  design('serverless-api', 'api', '200', {
    category: 'Serverless',
    title: 'Serverless API',
    description:
      'An API on API Gateway, Lambda and DynamoDB that runs only when it is called, and is paid for by the request.',
    cost: 'About $40 a month',
  }),
  design('data-lake', 'database', '300', {
    category: 'Analytics',
    title: 'Data Lake Architecture',
    description:
      'Files in Amazon S3 that analysts query with SQL: AWS Glue cleans them every night, and Lake Formation says who may read what.',
    cost: 'About $30 a month',
  }),
  design('hybrid-connectivity', 'settings_input_component', '400', {
    category: 'Connectivity',
    title: 'Hybrid Connectivity',
    description:
      'A data center joined to three AWS networks over two private Direct Connect lines, with a VPN behind them and one hub in the middle.',
    cost: 'About $4,160 a month',
  }),
];
