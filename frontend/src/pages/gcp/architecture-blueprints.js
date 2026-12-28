/**
 * The Google Cloud reference architectures this page renders whatever the content
 * API returns.
 *
 * WHY THIS IS ITS OWN FILE. These blueprints used to be declared inside
 * gcp/ArchitecturePage.jsx, which made "can this page be empty?" a question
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
    icon: 'hub',
    category: 'Compute',
    title: 'Global Load Balancing',
    slug: 'global-load-balancing',
    description:
      'Global external Application Load Balancer with Cloud Armor, a cache close to the users, and failover between two regions.',
    level: 'Production',
    cost: 'About $240 a month',
    featured: true,
  },
  {
    id: 2,
    icon: 'storage',
    category: 'Data',
    title: 'BigQuery Data Lake',
    slug: 'bigquery-data-lake',
    description:
      'Raw files in Cloud Storage become clean BigQuery tables every night, checked by Knowledge Catalog. Analysts see only what they may. The cost is without Looker.',
    level: 'Production',
    cost: 'About $40 a month',
  },
  {
    id: 3,
    icon: 'computer',
    category: 'Networking',
    title: 'Hybrid Interconnect',
    slug: 'hybrid-interconnect',
    description:
      'Private connectivity pattern using Dedicated Interconnect, Cloud Router, and HA VPN fallback for critical hybrid systems.',
    level: 'Mission Critical',
    cost: 'About $7,250 a month',
  },
  {
    id: 4,
    icon: 'psychology',
    category: 'AI/ML',
    title: 'Vertex AI Pipeline',
    slug: 'vertex-ai-pipeline',
    description:
      'Machine learning from data to an approved model in service, with a pipeline, a feature store, a model registry and an endpoint that is watched.',
    level: 'Production',
    cost: 'About $820 a month',
  },
  {
    id: 5,
    icon: 'shield',
    category: 'Security',
    title: 'Zero Trust Security',
    slug: 'zero-trust-security',
    description:
      'Private applications behind Identity-Aware Proxy, which checks the person and the device on every request, with a perimeter around the data.',
    level: 'Mission Critical',
    cost: 'About $590 a month',
  },
  {
    id: 6,
    icon: 'cloud',
    category: 'Serverless',
    title: 'Cloud Run Microservices',
    slug: 'cloud-run-microservices',
    description:
      'Two containers on Cloud Run that meet only through a message: Pub/Sub and Eventarc between them, and a service account with few rights for each.',
    level: 'Production',
    cost: 'About $30 a month',
  },
];
