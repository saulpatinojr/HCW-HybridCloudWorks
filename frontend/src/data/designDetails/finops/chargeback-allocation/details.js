/**
 * The deep dive of "Chargeback & Allocation": its services, how it stands
 * against the FinOps Framework, how to build it and what it costs.
 *
 * Loaded only when somebody opens the design (see ../../index.js). What every
 * field means: docs/content/design-details.md.
 */
import terraformCode from './main.tf?raw';
import {
  GCP_PRICES,
  GCP_TERRAFORM_CHECKED,
  capability,
  costLine,
  finopsAssessment,
  iconsOf,
} from '@/lib/designDetails/authoring';

const DOCS = 'https://docs.cloud.google.com';
const icon = iconsOf('gcp');

// The `steps` of a service are the numbers of "How it works" it takes part in.
const serviceDetails = [
  {
    id: 'gke',
    name: 'Google Kubernetes Engine',
    icon: icon('gke'),
    steps: [1, 2],
    summary:
      'The shared clusters whose cost is split. They are yours already, so the Terraform reads from them and does not build them.',
    settings: [
      'One namespace for each team, with the name of the team. That name is what ties the use to an owner.',
      'All cost of the projects you list as cluster projects counts as cluster cost, apart from Cloud Logging. Keep other workloads out of them.',
      'Half of the cost is split by CPU and half by memory. Change the two weights when your nodes cost more for one of them.',
      'GKE has a cost allocation of its own. It goes by what a team asked for and not by what it used, so this design does not need it.',
    ],
    docs: {
      label: 'GKE cost allocation, and what it goes by',
      url: `${DOCS}/kubernetes-engine/docs/how-to/cost-allocations`,
    },
  },
  {
    id: 'network-hub',
    name: 'Network hub',
    icon: icon('networking'),
    steps: [1, 2],
    summary:
      'The project with the network that everybody shares. Its cost goes to the teams by the bytes their pods send.',
    settings: [
      'You name the hub’s project in a variable. With none, there is no network cost to split.',
      'The bytes are all that a pod sends, inside its cluster too. It is a stand-in for traffic through the hub and not the traffic itself.',
      'Teams that do not run on the clusters send bytes that nobody counts here. Give their projects a label, so they carry their own cost.',
    ],
    docs: {
      label: 'A hub-and-spoke network on Google Cloud',
      url: `${DOCS}/architecture/deploy-hub-spoke-vpc-network-topology`,
    },
  },
  {
    id: 'cloud-logging',
    name: 'Cloud Logging',
    icon: icon('observability'),
    steps: [1, 2],
    summary:
      'The logs of the clusters. Their cost is a pool of its own, split by how many bytes of logs each team writes.',
    settings: [
      'It costs $0.50 for each GiB stored, after the first 50 GiB of a project in a month.',
      'The log volume comes from a measurement that Google keeps for every namespace, so nobody has to read the logs.',
      'Logs you exclude are not counted.',
      'Support and other charges without a project are a pool too. Nothing measures them, so all of it goes by the fixed shares.',
    ],
    docs: {
      label: 'Log-based metrics',
      url: `${DOCS}/logging/docs/logs-based-metrics`,
    },
  },
  {
    id: 'billing-export',
    name: 'Cloud Billing export to BigQuery',
    icon: icon('bigquery'),
    steps: [1, 2],
    summary:
      'Google writes the detailed bill of the billing account into one table, and adds to it through the day.',
    settings: [
      'Terraform makes the empty dataset. A person switches the export on in the console, and Google’s guide shows no other way.',
      'A billing account sends each kind of export to one dataset only. If yours is on already, decide which dataset it should be.',
      'In a single region such as Iowa the table starts on the day you switch it on. Older costs are not added.',
      'The month is the one on the invoice. Use that is reported late can land on the next invoice.',
      'Only the split job may read it. The teams see the results.',
    ],
    docs: {
      label: 'Set up the Cloud Billing export',
      url: `${DOCS}/billing/docs/how-to/export-data-bigquery-setup`,
    },
  },
  {
    id: 'cloud-monitoring',
    name: 'Cloud Monitoring',
    icon: icon('observability'),
    steps: [2],
    summary:
      'Knows what every namespace used. The job asks it once a day for yesterday’s CPU, memory, bytes sent and log volume.',
    settings: [
      'GKE sends these numbers by itself, and Google does not charge for them. No collector is added to the nodes.',
      'The CPU and memory of a container are read once a minute.',
      'What the nodes could give, minus what was used, is kept as idle capacity.',
      'The job may only read measurements, and only in the cluster projects.',
    ],
    docs: {
      label: 'The GKE system metrics',
      url: `${DOCS}/monitoring/api/metrics_kubernetes`,
    },
  },
  {
    id: 'split-rules-job',
    name: 'Split rules job on Cloud Run',
    icon: icon('cloud-run'),
    steps: [2, 3],
    summary:
      'A short job that measures yesterday and then splits the months that are still open. Between runs there is nothing to pay for.',
    settings: [
      'It adds up the split and compares it with the bill. If they differ by a cent or more, it changes nothing and fails.',
      'Every run replaces the month as a whole, so running it twice does no harm.',
      'Until day 10 it works on the month before as well. After that the month before stays as it is.',
      'A run that fails sends an email. A day it did not measure is missing from that month, and the other days carry the split.',
      'It runs Google’s own Google Cloud CLI image, fixed to one build. Google removes builds after a year, so plan an update.',
    ],
    docs: {
      label: 'Create Cloud Run jobs',
      url: `${DOCS}/run/docs/create-jobs`,
    },
  },
  {
    id: 'unit-cost-tables',
    name: 'Unit cost tables in BigQuery',
    icon: icon('bigquery'),
    steps: [3, 4],
    summary:
      'Hold the result: who pays how much of which pool, by which rule, and what one order or one active user cost.',
    settings: [
      'Every cost says how it got its owner: direct, measured or fixed.',
      'A project outside the shared ones belongs to the team in its label called team. Without that label the cost shows as unassigned.',
      'You load the business numbers, one row for each month, team and measure. A month without a row has no unit cost.',
      'The view journal_entries shows a month from day 11 of the next one, when it no longer changes.',
      'Everyone you name as a reader sees the costs of all teams.',
    ],
    docs: {
      label: 'Partitioned tables',
      url: `${DOCS}/bigquery/docs/partitioned-tables`,
    },
  },
  {
    id: 'data-studio',
    name: 'Data Studio',
    icon: icon('data-analytics'),
    steps: [4],
    summary:
      'Shows each team its share, next to the rules that made it. It was called Looker Studio until April 2026, and Google does not charge for it.',
    settings: [
      'Terraform cannot make a report, so you build it: one page for costs, one for unit costs, one for the rules.',
      'With the owner’s credentials, which is the default, anybody you share the report with sees the numbers without access to BigQuery.',
      'The queries behind it are billed to this project. The tables they read are small.',
      'If you have Looker already, point it at the same dataset.',
    ],
    docs: {
      label: 'Connect Data Studio to BigQuery',
      url: `${DOCS}/data-studio/connect-to-google-bigquery`,
    },
  },
  {
    id: 'cloud-scheduler',
    name: 'Cloud Scheduler',
    icon: icon('developer-tools'),
    steps: [2, 4],
    summary: 'Starts the job every day at 09:00 UTC. It has no part in the numbers.',
    settings: [
      'Its account may start this one job and nothing else.',
      'Once in a while it can start a job twice. Here that only repeats the same split.',
    ],
    docs: {
      label: 'Run Cloud Run jobs on a schedule',
      url: `${DOCS}/run/docs/execute/jobs-on-schedule`,
    },
  },
];

const waf = finopsAssessment('2026-12-28', [
  capability(
    'data-ingestion',
    'partly',
    'The bill and the measured use arrive every day, and a failed run sends an email. Only Google Cloud is covered.'
  ),
  capability(
    'allocation',
    'partly',
    'Every shared pool has a rule, and the split has to add up to the bill. A project without a team label shows as unassigned, and nobody is told.'
  ),
  capability(
    'reporting-analytics',
    'partly',
    'The tables hold the cost of each team by month, pool and rule. The report on top is yours to build, and nothing on it says how fresh the numbers are.'
  ),
  capability(
    'anomaly-management',
    'open',
    'Nothing compares a day with the days before. A team sees a jump when it looks at its numbers.'
  ),
  capability(
    'planning-estimating',
    'open',
    'It splits what was spent. It does not estimate what a new service would cost.'
  ),
  capability(
    'forecasting',
    'open',
    'The history of each team builds up month by month. Nothing here looks ahead with it.'
  ),
  capability(
    'budgeting',
    'open',
    'No team has a budget in this design. The one budget in the Terraform is for the design itself.'
  ),
  capability(
    'kpis-benchmarking',
    'partly',
    'All teams are measured the same way, so their unit costs can be compared. There is no target to compare them with.'
  ),
  capability(
    'unit-economics',
    'partly',
    'It gives the cost of one order or one active user. Which numbers matter is your choice, and you load them.'
  ),
  capability(
    'usage-optimization',
    'partly',
    'Idle capacity is measured every day and has a price. Nothing makes a cluster smaller.'
  ),
  capability(
    'rate-optimization',
    'open',
    'Costs are split after the credits you already get. Nothing looks for a better price.'
  ),
  capability(
    'licensing-saas',
    'open',
    'Only what is on the Google Cloud bill is split. Software you pay for elsewhere is not in it.'
  ),
  capability(
    'sustainability',
    'open',
    'Money is split and carbon is not. No emissions data is loaded.'
  ),
  capability(
    'governance-policy-risk',
    'partly',
    'The rules are in one file, and everybody can read them as a table. No policy makes a team label its projects.'
  ),
  capability(
    'invoicing-chargeback',
    'partly',
    'Closed months turn into entries for the ledger. Checking them against the invoice, adding account codes and booking them is up to finance.'
  ),
  capability(
    'automation-tools-services',
    'partly',
    'Measuring, splitting and closing a month run by themselves. Loading the business numbers and building the report do not.'
  ),
  capability(
    'intersecting-disciplines',
    'partly',
    'Finance and engineering read the same tables and the same rules. Agreeing on the fixed shares takes a meeting that no job can replace.'
  ),
]);

const deploymentSteps = [
  'Agree on the fixed shares with the teams first. They decide who pays for idle capacity and support, and they are the part people argue about.',
  'Take a project of its own that is linked to the billing account. Switch on the Cloud Resource Manager and Service Usage APIs there by hand, because Terraform needs both to start.',
  'You need the role Billing Account Costs Manager or Billing Account Administrator, and the right to give access in the cluster projects.',
  'Put a label called team on every project that belongs to one team, with the name the team has in the variable team_fixed_shares.',
  'Save the file as main.tf, fill in its variables and run terraform apply.',
  'In the console, open Billing export and switch on the detailed usage cost for the dataset in the output billing_export_dataset. The first rows can take a few hours. Until then the daily job fails and sends you an email.',
  'Run the job once by hand and read the table allocated_costs. The first month is not complete, so do not charge anybody for it.',
  'Load the business numbers of a month, and connect Data Studio to the results. Put the view split_rules and the view team_shares on the report too.',
  'When the invoice of the first full month is out, compare its total with the total in allocated_costs. Only then add the account of the ledger to the variable readers, and let it read journal_entries.',
];

const costAnalysis = {
  region: 'Iowa (us-central1)',
  checkedOn: '2026-12-28',
  source: GCP_PRICES,
  lines: [
    costLine(
      'BigQuery queries',
      0.4,
      'TiB read',
      6.25,
      'The job reads the open month every day, and the month before until day 10.'
    ),
    costLine('BigQuery storage, the last three months', 90, 'GiB', 0.023),
    costLine(
      'BigQuery storage, the ten months before',
      300,
      'GiB',
      0.016,
      'A day of the bill that has not changed for 90 days costs less.'
    ),
    costLine(
      'Cloud Run job, CPU',
      0.054,
      'blocks of 100,000 vCPU-seconds',
      1.8,
      'One vCPU for three minutes a day.'
    ),
    costLine('Cloud Run job, memory', 0.054, 'blocks of 100,000 GiB-seconds', 0.2),
    costLine('Cloud Scheduler', 1, 'job', 0.1),
  ],
  assumptions: [
    'A detailed bill that grows by 30 GiB a month, with 13 months kept. In the first months there is less to store.',
    'The columns the job needs are about a fifth of the table. BigQuery bills the columns a query reads and not the rest.',
    'No free tier is counted. BigQuery gives 1 TiB of queries and 10 GiB of storage a month for free, Cloud Run gives more than this job uses, and three Cloud Scheduler jobs are free for each billing account.',
    'Cents each, so not listed: reading the measurements, the job’s own log, and the queries of the reports.',
    'Alerts on log lines have no price on Google’s page today.',
    'Only what this design adds. The clusters, the network and the logs are paid for already.',
    'On-demand prices in US dollars, before tax and before any discount you have.',
  ],
  optimizations: [
    'Delete old months of the bill when finance no longer needs them. Storage is most of this cost.',
    'Set a daily limit on query use in this project, so a report somebody writes cannot read the whole bill every hour.',
  ],
};

export default {
  serviceDetails,
  waf,
  terraformCode,
  terraformChecked: GCP_TERRAFORM_CHECKED,
  deploymentSteps,
  costAnalysis,
};
