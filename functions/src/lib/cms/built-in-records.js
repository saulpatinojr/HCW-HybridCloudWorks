/**
 * built-in-records.js: the designs and labs that are kept as code in the
 * website's half of the repository, as a short list the server can read.
 *
 * WRITTEN BY A SCRIPT. Do not edit it by hand. It is written from
 * frontend/src/data/builtInRecordIndex.js by
 * `node scripts/write-built-in-records.mjs`, run in `frontend/`, and
 * frontend/src/data/builtInRecordIndex.test.js fails when the two differ.
 *
 * Each design: its id (`<provider>:<slug>`), title, provider and the path
 * of its page. Each lab: its id, title, the provider hubs it is listed
 * under, whether it is open (`available`) or not yet (`coming`), and the
 * path of its page. record-sources/readers.js turns them into picker rows.
 *
 * This file imports nothing, so the website's tests can read it.
 */

export const BUILT_IN_DESIGNS = Object.freeze([
  Object.freeze({"id":"aws:global-load-balancing","title":"Global Load Balancing","provider":"aws","path":"/aws/architecture-designs/global-load-balancing"}),
  Object.freeze({"id":"aws:multi-region-dr","title":"Multi-Region DR","provider":"aws","path":"/aws/architecture-designs/multi-region-dr"}),
  Object.freeze({"id":"aws:container-orchestration","title":"Container Orchestration","provider":"aws","path":"/aws/architecture-designs/container-orchestration"}),
  Object.freeze({"id":"aws:serverless-api","title":"Serverless API","provider":"aws","path":"/aws/architecture-designs/serverless-api"}),
  Object.freeze({"id":"aws:data-lake","title":"Data Lake Architecture","provider":"aws","path":"/aws/architecture-designs/data-lake"}),
  Object.freeze({"id":"aws:hybrid-connectivity","title":"Hybrid Connectivity","provider":"aws","path":"/aws/architecture-designs/hybrid-connectivity"}),
  Object.freeze({"id":"azure:secure-2-tier-azure","title":"Secure 2-Tier Application on Azure","provider":"azure","path":"/azure/architecture-designs/secure-2-tier-azure"}),
  Object.freeze({"id":"azure:enterprise-hub-spoke-landing-zone","title":"Enterprise Hub-and-Spoke Landing Zone","provider":"azure","path":"/azure/architecture-designs/enterprise-hub-spoke-landing-zone"}),
  Object.freeze({"id":"azure:azure-vmware-estate-migration","title":"Azure VMware Estate Migration","provider":"azure","path":"/azure/architecture-designs/azure-vmware-estate-migration"}),
  Object.freeze({"id":"azure:finops-guardrails-azure","title":"FinOps Guardrails for Azure Subscriptions","provider":"azure","path":"/azure/architecture-designs/finops-guardrails-azure"}),
  Object.freeze({"id":"azure:global-data-tier-cosmos-sql","title":"Global Data Tier with Cosmos DB + SQL","provider":"azure","path":"/azure/architecture-designs/global-data-tier-cosmos-sql"}),
  Object.freeze({"id":"azure:zero-trust-identity-control-plane","title":"Zero Trust Identity Control Plane","provider":"azure","path":"/azure/architecture-designs/zero-trust-identity-control-plane"}),
  Object.freeze({"id":"azure:event-driven-serverless-mesh","title":"Event-Driven Serverless Integration Mesh","provider":"azure","path":"/azure/architecture-designs/event-driven-serverless-mesh"}),
  Object.freeze({"id":"finops:multi-cloud-cost-optimization","title":"Multi-Cloud Cost Optimization","provider":"finops","path":"/finops/architecture-designs/multi-cloud-cost-optimization"}),
  Object.freeze({"id":"finops:real-time-cost-dashboard","title":"Real-time Cost Dashboard","provider":"finops","path":"/finops/architecture-designs/real-time-cost-dashboard"}),
  Object.freeze({"id":"finops:chargeback-allocation","title":"Chargeback & Allocation","provider":"finops","path":"/finops/architecture-designs/chargeback-allocation"}),
  Object.freeze({"id":"finops:ri-savings-plan-automation","title":"RI & Savings Plan Automation","provider":"finops","path":"/finops/architecture-designs/ri-savings-plan-automation"}),
  Object.freeze({"id":"finops:budget-policy-framework","title":"Budget & Policy Framework","provider":"finops","path":"/finops/architecture-designs/budget-policy-framework"}),
  Object.freeze({"id":"finops:waste-identification-alerts","title":"Waste Identification & Alerts","provider":"finops","path":"/finops/architecture-designs/waste-identification-alerts"}),
  Object.freeze({"id":"gcp:global-load-balancing","title":"Global Load Balancing","provider":"gcp","path":"/gcp/architecture-designs/global-load-balancing"}),
  Object.freeze({"id":"gcp:bigquery-data-lake","title":"BigQuery Data Lake","provider":"gcp","path":"/gcp/architecture-designs/bigquery-data-lake"}),
  Object.freeze({"id":"gcp:hybrid-interconnect","title":"Hybrid Interconnect","provider":"gcp","path":"/gcp/architecture-designs/hybrid-interconnect"}),
  Object.freeze({"id":"gcp:vertex-ai-pipeline","title":"Vertex AI Pipeline","provider":"gcp","path":"/gcp/architecture-designs/vertex-ai-pipeline"}),
  Object.freeze({"id":"gcp:zero-trust-security","title":"Zero Trust Security","provider":"gcp","path":"/gcp/architecture-designs/zero-trust-security"}),
  Object.freeze({"id":"gcp:cloud-run-microservices","title":"Cloud Run Microservices","provider":"gcp","path":"/gcp/architecture-designs/cloud-run-microservices"}),
]);

export const BUILT_IN_LABS = Object.freeze([
  Object.freeze({"id":"landing-zone-builder-output","title":"Validate a Landing Zone Builder download","providers":["azure","terraform"],"status":"available","path":"/azure/education/labs/landing-zone-builder-output"}),
  Object.freeze({"id":"wsl-containers-walkthrough","title":"WSL2 Container Sandbox for Coding Agents","providers":["azure"],"status":"coming","path":"/azure/education/labs/wsl-containers-walkthrough"}),
  Object.freeze({"id":"defender-wsl-plugin-walkthrough","title":"Defender for Endpoint WSL2 Plug-in & Hunting Walkthrough","providers":["azure"],"status":"coming","path":"/azure/education/labs/defender-wsl-plugin-walkthrough"}),
  Object.freeze({"id":"aws-transit-gateway-walkthrough","title":"AWS Multi-Account Transit Gateway Walkthrough","providers":["aws"],"status":"coming","path":"/aws/education/labs/aws-transit-gateway-walkthrough"}),
  Object.freeze({"id":"gcp-shared-vpc-walkthrough","title":"Google Cloud Shared VPC & Org Policies Walkthrough","providers":["gcp"],"status":"coming","path":"/gcp/education/labs/gcp-shared-vpc-walkthrough"}),
  Object.freeze({"id":"vmware-hcx-migration-walkthrough","title":"VMware HCX Hybrid Interconnect & Migration Walkthrough","providers":["vmware"],"status":"coming","path":"/vmware/education/labs/vmware-hcx-migration-walkthrough"}),
  Object.freeze({"id":"terraform-validate-walkthrough","title":"Terraform validate, step by step","providers":["terraform"],"status":"available","path":"/terraform/education/labs/terraform-validate-walkthrough"}),
  Object.freeze({"id":"ansible-syntax-check-walkthrough","title":"Ansible syntax check, step by step","providers":["ansible"],"status":"available","path":"/ansible/education/labs/ansible-syntax-check-walkthrough"}),
  Object.freeze({"id":"docker-sandbox-agent-walkthrough","title":"Docker Sandboxes & Agent Containment Walkthrough","providers":["docker"],"status":"coming","path":"/docker/education/labs/docker-sandbox-agent-walkthrough"}),
  Object.freeze({"id":"kubernetes-manifest-check-walkthrough","title":"Kubernetes manifests and a Helm chart, checked offline","providers":["azure"],"status":"available","path":"/azure/education/labs/kubernetes-manifest-check-walkthrough"}),
]);
