/**
 * The width and height of each design's drawn picture, and nothing else of
 * it, written out here by hand.
 *
 * WHY A SECOND, SMALL FILE. `index.js` beside this file loads every
 * diagram's whole data file (its steps and parts), which a design's own
 * page needs. A card that only shows the picture, such as the home page's,
 * would otherwise download all of that to learn two numbers. This file
 * imports nothing, so a page that reads it downloads only these lines.
 *
 * HELD TO THE DATA BY A TEST. designDiagrams.test.js fails when a drawn
 * design is missing here, when one here is not drawn, or when a size
 * differs from the design's data file. That test also holds each picture to
 * a file the site serves. So a new or redrawn diagram needs its row here.
 *
 * A design with no row has no picture: `diagramPicture` answers null.
 */
const SIZES = Object.freeze({
  'aws/container-orchestration': [1590, 990],
  'aws/data-lake': [1590, 800],
  'aws/global-load-balancing': [1590, 990],
  'aws/hybrid-connectivity': [1590, 950],
  'aws/multi-region-dr': [1590, 990],
  'aws/serverless-api': [1590, 790],
  'azure/azure-vmware-estate-migration': [1590, 860],
  'azure/enterprise-hub-spoke-landing-zone': [1590, 900],
  'azure/event-driven-serverless-mesh': [1590, 900],
  'azure/finops-guardrails-azure': [1590, 860],
  'azure/global-data-tier-cosmos-sql': [1590, 1000],
  'azure/secure-2-tier-azure': [1590, 890],
  'azure/zero-trust-identity-control-plane': [1590, 880],
  'finops/budget-policy-framework': [1590, 790],
  'finops/chargeback-allocation': [1590, 800],
  'finops/multi-cloud-cost-optimization': [1590, 800],
  'finops/real-time-cost-dashboard': [1590, 800],
  'finops/ri-savings-plan-automation': [1590, 780],
  'finops/waste-identification-alerts': [1590, 790],
  'gcp/bigquery-data-lake': [1590, 780],
  'gcp/cloud-run-microservices': [1590, 800],
  'gcp/global-load-balancing': [1590, 900],
  'gcp/hybrid-interconnect': [1590, 890],
  'gcp/vertex-ai-pipeline': [1590, 780],
  'gcp/zero-trust-security': [1590, 830],
});

/** Every design that has a row, as `provider/slug`. */
export const SIZED_DIAGRAMS = Object.freeze(Object.keys(SIZES));

/** A design's picture with its size, `{ src, width, height }`, or null. */
export function diagramPicture(provider, slug) {
  const key = `${provider}/${slug}`;
  if (!Object.hasOwn(SIZES, key)) return null;
  const [width, height] = SIZES[key];
  return { src: `/diagrams/${provider}/${slug}.svg`, width, height };
}
