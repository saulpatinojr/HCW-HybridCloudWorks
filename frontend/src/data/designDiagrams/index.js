/**
 * The drawn diagrams of the architecture designs in `../architectures.js`.
 *
 * One JSON file per design, written by the drawing tool and not by hand: the
 * picture's size and words, and for each step of "How it works" where its
 * number is and which parts light up. The files a reader gets are in
 * `public/diagrams/<provider>/`: the picture (`.svg`), the same for a link
 * preview (`.png`), and the editable source (`.drawio`).
 *
 * How to add or change one: docs/content/design-diagrams.md. The test beside
 * this file fails when a picture and its data, or its page, stop matching.
 */
import azureVmwareEstateMigration from './azure/azure-vmware-estate-migration.json';
import enterpriseHubSpokeLandingZone from './azure/enterprise-hub-spoke-landing-zone.json';
import eventDrivenServerlessMesh from './azure/event-driven-serverless-mesh.json';
import finopsGuardrailsAzure from './azure/finops-guardrails-azure.json';
import globalDataTierCosmosSql from './azure/global-data-tier-cosmos-sql.json';
import secure2TierAzure from './azure/secure-2-tier-azure.json';
import zeroTrustIdentityControlPlane from './azure/zero-trust-identity-control-plane.json';
import containerOrchestration from './aws/container-orchestration.json';
import dataLake from './aws/data-lake.json';
import awsGlobalLoadBalancing from './aws/global-load-balancing.json';
import hybridConnectivity from './aws/hybrid-connectivity.json';
import multiRegionDr from './aws/multi-region-dr.json';
import serverlessApi from './aws/serverless-api.json';
import bigqueryDataLake from './gcp/bigquery-data-lake.json';
import cloudRunMicroservices from './gcp/cloud-run-microservices.json';
import gcpGlobalLoadBalancing from './gcp/global-load-balancing.json';
import hybridInterconnect from './gcp/hybrid-interconnect.json';
import vertexAiPipeline from './gcp/vertex-ai-pipeline.json';
import zeroTrustSecurity from './gcp/zero-trust-security.json';
import budgetPolicyFramework from './finops/budget-policy-framework.json';
import chargebackAllocation from './finops/chargeback-allocation.json';
import multiCloudCostOptimization from './finops/multi-cloud-cost-optimization.json';
import realTimeCostDashboard from './finops/real-time-cost-dashboard.json';
import riSavingsPlanAutomation from './finops/ri-savings-plan-automation.json';
import wasteIdentificationAlerts from './finops/waste-identification-alerts.json';

const DIAGRAMS = {
  azure: {
    'azure-vmware-estate-migration': azureVmwareEstateMigration,
    'enterprise-hub-spoke-landing-zone': enterpriseHubSpokeLandingZone,
    'event-driven-serverless-mesh': eventDrivenServerlessMesh,
    'finops-guardrails-azure': finopsGuardrailsAzure,
    'global-data-tier-cosmos-sql': globalDataTierCosmosSql,
    'secure-2-tier-azure': secure2TierAzure,
    'zero-trust-identity-control-plane': zeroTrustIdentityControlPlane,
  },
  aws: {
    'container-orchestration': containerOrchestration,
    'data-lake': dataLake,
    'global-load-balancing': awsGlobalLoadBalancing,
    'hybrid-connectivity': hybridConnectivity,
    'multi-region-dr': multiRegionDr,
    'serverless-api': serverlessApi,
  },
  gcp: {
    'bigquery-data-lake': bigqueryDataLake,
    'cloud-run-microservices': cloudRunMicroservices,
    'global-load-balancing': gcpGlobalLoadBalancing,
    'hybrid-interconnect': hybridInterconnect,
    'vertex-ai-pipeline': vertexAiPipeline,
    'zero-trust-security': zeroTrustSecurity,
  },
  finops: {
    'budget-policy-framework': budgetPolicyFramework,
    'chargeback-allocation': chargebackAllocation,
    'multi-cloud-cost-optimization': multiCloudCostOptimization,
    'real-time-cost-dashboard': realTimeCostDashboard,
    'ri-savings-plan-automation': riSavingsPlanAutomation,
    'waste-identification-alerts': wasteIdentificationAlerts,
  },
};

/** Every drawn design as `{ provider, slug }`. */
export const DRAWN_DESIGNS = Object.keys(DIAGRAMS).flatMap((provider) =>
  Object.keys(DIAGRAMS[provider]).map((slug) => ({ provider, slug }))
);

/** The diagram of a built-in design with the addresses of its files, or null. */
export function designDiagram(provider, slug) {
  const catalogue = Object.hasOwn(DIAGRAMS, provider) ? DIAGRAMS[provider] : {};
  if (!Object.hasOwn(catalogue, slug)) return null;
  const base = `/diagrams/${provider}/${slug}`;
  return {
    ...catalogue[slug],
    picture: `${base}.svg`,
    sharePicture: `${base}.png`,
    source: `${base}.drawio`,
  };
}
