/**
 * The deep dive of "FinOps Guardrails for Azure Subscriptions": its services,
 * its Well-Architected assessment and how to build it. It has no monthly cost
 * of its own worth a number; `leftOut.cost` says why.
 *
 * What every field means: docs/content/design-details.md.
 */
import terraformCode from './main.tf?raw';
import {
  TERRAFORM_CHECKED,
  azureAssessment,
  cost,
  iconsOf,
  operations,
  performance,
  reliability,
  security,
} from '@/lib/designDetails/authoring';

const LEARN = 'https://learn.microsoft.com/en-us/azure';
const icon = iconsOf('azure');

// The `steps` of a service are the numbers of "How it works" it takes part in.
const serviceDetails = [
  {
    id: 'azure-policy',
    name: 'Azure Policy',
    icon: icon('policy'),
    steps: [1],
    summary:
      'Refuses a resource group without its three tags, and copies the tags to what is created inside it. That is how every cost gets an owner.',
    settings: [
      'Three rules refuse a resource group that lacks environment, owner or cost-center.',
      'Three more add a missing tag to a resource, with the value of its group. A tag that is already there is not changed.',
      'All six are rules that Microsoft wrote, assigned to the whole subscription. With enforce_tags set to false they only report.',
      'A list of allowed virtual machine sizes is there too, and does nothing until you fill it in. Use it in a sandbox.',
      'Groups that Azure makes itself come without tags, so NetworkWatcherRG is left alone. Add others you meet to tag_exempt_resource_groups.',
    ],
    docs: {
      label: 'Assign policy definitions for tag compliance',
      url: `${LEARN}/azure-resource-manager/management/tag-policies`,
    },
  },
  {
    id: 'cost-exports',
    name: 'Cost Management exports',
    icon: icon('cost-export'),
    steps: [2],
    summary:
      'Writes the month’s costs so far to a file every day, in the FOCUS format, with actual and amortized cost side by side.',
    settings: [
      'One daily export for the subscription, of the dataset “Cost and usage details (FOCUS)”.',
      'You make it in the portal. The Terraform provider offers only the older actual, amortized and usage files.',
      'Each day’s run replaces the file of the day before, so the month is not stored thirty times.',
      'It needs an Enterprise Agreement or a Microsoft Customer Agreement. A pay-as-you-go account of the older online kind cannot export FOCUS.',
    ],
    docs: {
      label: 'Create and manage Cost Management exports',
      url: `${LEARN}/cost-management-billing/costs/tutorial-improved-exports`,
    },
  },
  {
    id: 'storage',
    name: 'Azure Storage',
    icon: icon('storage-accounts'),
    steps: [2],
    summary:
      'Holds the daily cost files for your reports. It lets in Cost Management and the address ranges you name, and nobody else.',
    settings: [
      'One private container, called focus. Azure keeps its copies in one region.',
      'Files move to the cool tier after 30 days and are deleted after three years.',
      'One Microsoft Entra group may read the files. It cannot change them.',
      'A deleted file can be brought back for 7 days.',
    ],
    docs: {
      label: 'Azure Storage firewall rules',
      url: `${LEARN}/storage/common/storage-network-security`,
    },
  },
  {
    id: 'budgets',
    name: 'Cost Management budgets',
    icon: icon('cost-budgets'),
    steps: [3],
    summary:
      'Compare what was spent, and what is likely to be spent, with a monthly amount. They send an email. They do not stop anything.',
    settings: [
      'One budget for the subscription and one for each workload’s resource group.',
      'An email at 50%, 80% and 100% of what was spent, and at 100% of what the month is heading for.',
      'All of them go to one action group: the engineering leads and finance. The owner of a workload hears about that one too.',
      'There is no default amount for the subscription. It is your number to choose.',
    ],
    docs: {
      label: 'Create and manage budgets',
      url: `${LEARN}/cost-management-billing/costs/tutorial-acm-create-budgets`,
    },
  },
  {
    id: 'anomaly-alerts',
    name: 'Cost anomaly alerts',
    icon: icon('cost-alerts'),
    steps: [4],
    summary:
      'Catch the day that does not look like the others, long before a monthly budget would notice.',
    settings: [
      'Each day is compared with what the last 60 days would suggest. A sudden drop counts as well as a rise.',
      'The check runs about 36 hours after the day ends, in UTC, so expect the email one to two days late.',
      'One email for each anomaly, with the resource groups that changed the most.',
      'Azure sends it with the access of whoever created the alert. If that person leaves, make it again.',
    ],
    docs: {
      label: 'Identify anomalies and unexpected changes in cost',
      url: `${LEARN}/cost-management-billing/understand/analyze-unexpected-charges`,
    },
  },
  {
    id: 'advisor',
    name: 'Azure Advisor',
    icon: icon('advisor'),
    steps: [5],
    summary:
      'Looks at how your resources are used and lists the ones you could shrink or remove. A person decides.',
    settings: [
      'Nothing to set up: it scans every subscription by itself, so it is not in the Terraform.',
      'It calls a virtual machine underused after watching it for seven days.',
      'Its advice on unattached disks is still in preview. Make a snapshot before you delete one.',
      'The savings it shows are at list price, without the discounts you already have.',
    ],
    docs: {
      label: 'Advisor cost recommendations',
      url: `${LEARN}/advisor/advisor-reference-cost-recommendations`,
    },
  },
];

const waf = azureAssessment('2026-12-28', [
  reliability(
    'RE:01',
    'reliability/simplify',
    'Keep the design simple',
    'met',
    'Built-in rules, budgets and one storage account. There is no server, script or dashboard to keep running.'
  ),
  reliability(
    'RE:05',
    'reliability/redundancy',
    'Add redundancy',
    'partly',
    'Azure runs the rules, budgets and alerts for you. The cost files are kept in one region only.'
  ),
  reliability(
    'RE:07',
    'reliability/self-preservation',
    'Heal by itself',
    'partly',
    'New resources get a missing tag by themselves. Older ones wait for a remediation task that a person starts.'
  ),
  reliability(
    'RE:09',
    'reliability/disaster-recovery',
    'Plan for losing the region',
    'open',
    'Cost Management can export up to 13 months again. Older files would be gone, and no plan says who does it.'
  ),
  reliability(
    'RE:10',
    'reliability/monitoring',
    'Watch its health',
    'open',
    'Nothing tells you when the daily export stops. You find out in its run history, or when a report looks old.'
  ),
  security(
    'SE:04',
    'security/segmentation',
    'Separate the parts',
    'partly',
    'The guardrails have a resource group of their own. The identity of the tag rules reaches the whole subscription.'
  ),
  security(
    'SE:05',
    'security/identity-access',
    'Limit who can do what',
    'partly',
    'Readers of the cost files can only read. The tag rules’ identity is Contributor on the subscription, the role Microsoft’s rule names.'
  ),
  security(
    'SE:06',
    'security/networking',
    'Control traffic both ways',
    'partly',
    'The storage account refuses every address you did not name. Reports still reach it over its public endpoint.'
  ),
  security(
    'SE:07',
    'security/encryption',
    'Encrypt data',
    'met',
    'The files travel over TLS 1.2 or newer and are encrypted twice where they are stored.'
  ),
  security(
    'SE:08',
    'security/harden-resources',
    'Harden every part',
    'partly',
    'No file can be made public and local users are off. The account keys still work, for reporting tools that need them.'
  ),
  security(
    'SE:10',
    'security/monitor-threats',
    'Detect threats',
    'open',
    'Nobody is told who reads the cost files. That needs a log workspace, which this design does not have.'
  ),
  cost(
    'CO:02',
    'cost-optimization/cost-model',
    'Keep a cost model',
    'partly',
    'Every workload has a monthly amount. Where that amount comes from is yours to write down.'
  ),
  cost(
    'CO:03',
    'cost-optimization/collect-review-cost-data',
    'Collect and review cost data',
    'met',
    'Actual and amortized costs arrive every day, with alerts at four points and a daily check for unusual spend.'
  ),
  cost(
    'CO:04',
    'cost-optimization/set-spending-guardrails',
    'Set spending guardrails',
    'partly',
    'Policy refuses untagged groups, and other machine sizes once you list yours. A budget warns and stops nothing.'
  ),
  cost(
    'CO:05',
    'cost-optimization/get-best-rates',
    'Get the best rates',
    'open',
    'Nothing here compares prices or buys a reservation. Advisor may suggest one, and it is a commitment, so it is yours to make.'
  ),
  cost(
    'CO:07',
    'cost-optimization/optimize-component-costs',
    'Remove what is not used',
    'partly',
    'Advisor lists idle machines and loose disks. Somebody has to open the list and act on it.'
  ),
  cost(
    'CO:08',
    'cost-optimization/optimize-environment-costs',
    'Spend less outside production',
    'partly',
    'The environment tag shows what each environment costs, and a sandbox can be held to small sizes. Nothing is turned off at night.'
  ),
  cost(
    'CO:10',
    'cost-optimization/optimize-data-costs',
    'Spend less on data',
    'met',
    'One copy of the files, a cheaper tier after 30 days, and an end date for each.'
  ),
  cost(
    'CO:14',
    'cost-optimization/consolidation',
    'Share what can be shared',
    'partly',
    'All workloads in a subscription share one export and one list of people. Each further subscription gets its own.'
  ),
  operations(
    'OE:05',
    'operational-excellence/infrastructure-as-code-design',
    'Build it from code',
    'partly',
    'Everything but the FOCUS export is in one Terraform file. The provider cannot make that export yet.'
  ),
  operations(
    'OE:07',
    'operational-excellence/observability',
    'Monitor the whole of it',
    'partly',
    'Spending is watched from three sides. The guardrails themselves are not: a failed export shows only in the portal.'
  ),
  operations(
    'OE:10',
    'operational-excellence/enable-automation',
    'Automate the routine',
    'partly',
    'Tags, exports, alerts and clean-up run by themselves. Fixing older resources and following advice do not.'
  ),
  operations(
    'OE:11',
    'operational-excellence/safe-deployments',
    'Release in small steps',
    'partly',
    'You can see what the tag rules would refuse before they refuse it. They then start for the whole subscription at once.'
  ),
  performance(
    'PE:03',
    'performance-efficiency/select-services',
    'Pick the right services',
    'met',
    'Azure’s own cost tools do the work, so there is nothing to size and nothing that fills up.'
  ),
  performance(
    'PE:04',
    'performance-efficiency/monitoring',
    'Measure performance',
    'open',
    'How long a warning takes to reach the right person is not measured, and an anomaly email is already a day or two late.'
  ),
  performance(
    'PE:05',
    'performance-efficiency/scale-partition',
    'Scale well',
    'partly',
    'A new workload is one more line in a variable. A new subscription is one more run of the file.'
  ),
  performance(
    'PE:07',
    'performance-efficiency/optimize-code-infrastructure',
    'Hand work to the platform',
    'met',
    'Tagging, forecasting, comparing and emailing are done by Azure, not by code of yours.'
  ),
]);

const deploymentSteps = [
  'Check your kind of Azure account first. FOCUS exports need an Enterprise Agreement or a Microsoft Customer Agreement. In a new subscription, Cost Management can take up to 48 hours to start.',
  'Save the file as main.tf and fill in its variables. If the subscription is already in use, set enforce_tags to false for now.',
  'Run terraform apply as an Owner of the subscription. It gives out roles, which a Contributor may not do.',
  'Open Compliance in Azure Policy and look at the resource groups without tags. Tag them, or add the ones Azure made itself to tag_exempt_resource_groups. Then set enforce_tags to true and apply again.',
  'In Azure Policy, create a remediation task for each of the three assignments in the output tag_assignments_to_remediate. That gives older resources their tags.',
  'In Cost Management, create an export of “Cost and usage details (FOCUS)” that runs every day, as Parquet, into the storage account and container from the outputs. You need to be Owner of the storage account for this, because it has a firewall.',
  'Open a smart view in Cost analysis for the subscription. That is what switches anomaly detection on.',
  'The next day, check that the export has a run with no error and that a file is in the container. Then point your report to it.',
  'Put half an hour a week in the calendar for the Cost tab in Azure Advisor, and name who goes.',
];

const leftOut = {
  cost: 'These guardrails cost next to nothing, so a monthly figure would only mislead. Microsoft charges nothing for Azure Policy on Azure resources or for Cost Management on an Azure subscription. The cost files are $0.0184 a month for each GB in East US 2, read on December 28, 2026.',
};

export default {
  serviceDetails,
  waf,
  terraformCode,
  terraformChecked: TERRAFORM_CHECKED,
  deploymentSteps,
  leftOut,
};
