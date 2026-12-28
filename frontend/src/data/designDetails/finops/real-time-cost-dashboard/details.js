/**
 * The deep dive of "Real-time Cost Dashboard": its services, its assessment
 * against the FinOps Framework, how to build it and what it costs.
 *
 * Loaded only when somebody opens the design (see ../../index.js). What every
 * field means: docs/content/design-details.md.
 */
import terraformCode from './main.tf?raw';
import {
  GCP_PRICES,
  GCP_TERRAFORM_CHECKED,
  HOURS,
  capability,
  costLine,
  finopsAssessment,
  iconsOf,
} from '@/lib/designDetails/authoring';

const GOOGLE = 'https://docs.cloud.google.com';
const icon = iconsOf('gcp');

// The `steps` of a service are the numbers of "How it works" it takes part in.
const serviceDetails = [
  {
    id: 'cloud-monitoring',
    name: 'Cloud Monitoring',
    icon: icon('observability'),
    steps: [1],
    summary:
      'Knows how much of each resource is in use right now. That is the only number about cost that is there within minutes.',
    settings: [
      'It does not send its metrics to Pub/Sub by itself. A small job reads them every five minutes and passes them on.',
      'A new number can take four minutes to show up. So the job reads the five minutes that ended five minutes ago.',
      'You name the projects to watch. The job may read their metrics and nothing else.',
      'It covers Google Cloud. Usage in AWS or Azure needs a collector of its own.',
    ],
    docs: {
      label: 'How soon metric data can be read',
      url: `${GOOGLE}/monitoring/api/v3/latency-n-retention`,
    },
  },
  {
    id: 'cloud-billing-export',
    name: 'Cloud Billing export',
    icon: icon('management-tools'),
    steps: [1, 3],
    summary:
      'Brings the billed cost to BigQuery, hours after the usage. It brings the price list too, which the estimate is made from.',
    settings: [
      'A person switches on two exports in the Billing console: “Detailed usage cost” and “Pricing”. Terraform cannot do that.',
      'Google gives no promise about when the data arrives. Some services report later than others.',
      'The detailed export has a line for each hour, and names the resource where the service reports one.',
      'A correction comes as a new line. An old line is not changed.',
      'The price list is exported once a day, with the list price of every SKU, and your own contract price if you have one.',
    ],
    docs: {
      label: 'Set up the export to BigQuery',
      url: `${GOOGLE}/billing/docs/how-to/export-data-bigquery-setup`,
    },
  },
  {
    id: 'pub-sub',
    name: 'Pub/Sub',
    icon: icon('data-analytics'),
    steps: [1, 2],
    summary:
      'Holds the usage numbers until Dataflow has read them, so nothing is lost when the pipeline stops for a while.',
    settings: [
      'A message waits for up to three days.',
      'The same number can arrive twice. The pipeline has to spot that, or it counts usage double.',
      'The subscription never expires, even after a quiet month.',
      'The messages stay in your region while they wait.',
    ],
    docs: {
      label: 'Subscription properties',
      url: `${GOOGLE}/pubsub/docs/subscription-properties`,
    },
  },
  {
    id: 'dataflow',
    name: 'Dataflow',
    icon: icon('data-analytics'),
    steps: [2],
    summary:
      'Multiplies each piece of usage by its list price and adds the team that owns the project. The result is an estimate for every five minutes.',
    settings: [
      'The pipeline is code that you write, in Python with Apache Beam. It never stops, and that makes it most of the bill.',
      'One worker with 2 vCPUs and 8 GB, and a second one when it falls behind.',
      'A table of yours says which metric is billed by which SKU. A metric that is not in it has no estimate.',
      'It uses the list price and knows nothing about free tiers, credits or commitments. So the estimate is often higher than the bill.',
      'The worker has no address on the internet.',
    ],
    docs: {
      label: 'Streaming Engine',
      url: `${GOOGLE}/dataflow/docs/streaming-engine`,
    },
  },
  {
    id: 'bigquery',
    name: 'BigQuery',
    icon: icon('bigquery'),
    steps: [3, 4],
    summary:
      'Keeps the estimate and the billed cost side by side, by the hour. One view picks the billed cost as soon as it is there.',
    settings: [
      'The view has a column called is_estimate. Show it in every chart, so nobody takes an estimate for a bill.',
      'The estimate is not deleted when the billed cost arrives. That way you can see how far off it was.',
      'Both tables are split by day and keep 13 months.',
      'Two small tables are yours to fill: the price of each metric, and the team and monthly budget of each project.',
      'Your FinOps group can read all of it. A limit for each team is not built.',
    ],
    docs: {
      label: 'BigQuery Storage Write API',
      url: `${GOOGLE}/bigquery/docs/write-api-grpc`,
    },
  },
  {
    id: 'cloud-run',
    name: 'Cloud Run',
    icon: icon('cloud-run'),
    steps: [1, 3],
    summary:
      'Runs the small jobs around the pipeline: the one that collects usage, and the one that puts the billed cost beside the estimate every day.',
    settings: [
      'The daily job starts at 10:00 UTC. It writes the last five days again, because billing data keeps arriving.',
      'It leaves out the last 24 hours. Half of an hour’s billed cost would look like a drop.',
      'Your three jobs share one container image. Each has an identity of its own, with only the access it needs.',
      'Each run is billed for at least one minute, so the job that starts every five minutes costs the most of the three.',
    ],
    docs: {
      label: 'Run a job on a schedule',
      url: `${GOOGLE}/run/docs/execute/jobs-on-schedule`,
    },
  },
  {
    id: 'alert-webhook',
    name: 'Alert webhook',
    icon: icon('integration-services'),
    steps: [4],
    summary:
      'Tells the team on call when the estimate jumps. It is the third job on Cloud Run, and it posts to the address of your on-call tool.',
    settings: [
      'It looks every 15 minutes at the last hour and at the last 24 hours, for each team and service, and compares them with the week before.',
      'By default it warns at one and a half times the usual amount, and only when that is $25 or more above it. Both are in one variable.',
      'The address is a secret in Secret Manager. You add it by hand.',
      'Each alert is a row in a table, with room for what it turned out to be. Use that to tune the two numbers.',
      'It warns. It does not switch anything off.',
    ],
    docs: {
      label: 'Secret Manager',
      url: `${GOOGLE}/secret-manager/docs/overview`,
    },
  },
  {
    id: 'data-studio',
    name: 'Data Studio',
    icon: icon('looker'),
    steps: [4],
    summary:
      'Shows each team its spend through the day, against its budget. You build the report yourself.',
    settings: [
      'It was called Looker Studio until April 2026. The diagram shows it with the sign of the Looker family. The product Looker is another one, with a price of its own.',
      'It keeps an answer for 12 hours by default. Set the data freshness of this report to 15 minutes, or the fast path is for nothing.',
      'It costs nothing. The queries behind it are billed to the project you pick.',
      'Give the estimate and the billed cost a different color, and write “estimate” next to the number.',
    ],
    docs: {
      label: 'Manage data freshness',
      url: `${GOOGLE}/data-studio/manage-data-freshness`,
    },
  },
];

const waf = finopsAssessment('2026-12-28', [
  capability(
    'data-ingestion',
    'partly',
    'Usage arrives within minutes and billing data every day, and the two are kept apart. Only metrics that you gave a price are seen, and only on Google Cloud.'
  ),
  capability(
    'allocation',
    'partly',
    'Every project has one team, for the estimate and for the billed cost. A project that teams share is not split, and labels are not used.'
  ),
  capability(
    'reporting-analytics',
    'partly',
    'Each number says if it is an estimate or billed, and a team can follow its own spend. Nothing marks an hour in which usage is missing.'
  ),
  capability(
    'anomaly-management',
    'partly',
    'A jump is found for a team and a service within about an hour, reaches the team on call and is kept with a verdict. A slow rise, or usage without a price, goes unseen.'
  ),
  capability(
    'forecasting',
    'open',
    'You see what the month has cost so far. Nothing works out what it will cost at the end.'
  ),
  capability(
    'budgeting',
    'partly',
    'A table holds the monthly budget of each project, and the report can show how much of it is used. Nobody is told when a budget runs out.'
  ),
  capability(
    'kpis-benchmarking',
    'partly',
    'Keeping both numbers lets you measure how far off the estimate was, and how many alerts were real. No target is set for either.'
  ),
  capability(
    'unit-economics',
    'open',
    'Spend is shown by team and service. There is no business number to divide it by, such as orders or customers.'
  ),
  capability(
    'usage-optimization',
    'open',
    'It shows who uses more than usual. It does not show whether a resource is idle or too large.'
  ),
  capability(
    'rate-optimization',
    'open',
    'The estimate uses the list price. Discounts and commitments show only once the billed cost is there, and nothing here looks at how well they are used.'
  ),
  capability(
    'sustainability',
    'open',
    'No carbon figures are collected, although the same usage could be a start for them.'
  ),
  capability(
    'governance-policy-risk',
    'open',
    'An alert is all that happens. No policy says who has to act on it, or by when.'
  ),
  capability(
    'invoicing-chargeback',
    'open',
    'The billed cost can still change until the invoice is made, and nothing compares it with that invoice. Do not charge a team from this report.'
  ),
  capability(
    'automation-tools-services',
    'partly',
    'Collecting, pricing, correcting and alerting run by themselves. The price of each metric and the team of each project are kept by hand.'
  ),
]);

const deploymentSteps = [
  'Make an empty project with billing, and switch on two APIs by hand: Service Usage and Cloud Resource Manager. Terraform switches on the others.',
  'Pick the few services that make up most of your bill, and look up which metrics show their usage. Start with three or four of them.',
  'Write the two programs: the streaming pipeline, and one image with the three jobs. Push both to an Artifact Registry repository in this project and region.',
  'Save the file as main.tf and fill in its variables. You need to be able to give out roles in every project that you watch.',
  'Run terraform apply. The pipeline and the jobs start right away. They cannot make an estimate yet, because there are no prices.',
  'In the Google Cloud Billing console, switch on “Detailed usage cost” and “Pricing”, and pick the dataset from the output billing_export_dataset for both. You have to be a Billing Account Administrator, and BigQuery Admin in the project. Prices can take up to 48 hours to show. Costs start on the day you switch it on.',
  'Fill the tables metric_prices and teams. Then put the address of your on-call tool in the secret from the output webhook_secret.',
  'After three days, compare the estimate of one day with its billed cost, service by service. Fix the units first when they are far apart.',
  'Build the report in Data Studio on the view spend_by_hour. Set its data freshness to 15 minutes, and show is_estimate in every chart.',
  'Run the alert for two weeks to a channel that nobody has to answer. Tune the two numbers, and only then send it to the people on call.',
];

const costAnalysis = {
  region: 'Iowa (us-central1)',
  checkedOn: '2026-12-28',
  source: GCP_PRICES,
  lines: [
    costLine(
      'Dataflow vCPUs, streaming',
      2 * HOURS,
      'vCPU-hours',
      0.069,
      'One worker with 2 vCPUs that never stops.'
    ),
    costLine(
      'Dataflow memory',
      (8 * HOURS) / 1000,
      'thousand GB-hours',
      3.557,
      'The same worker, with 8 GB.'
    ),
    costLine('Dataflow disk', 30, 'GB', 0.0394, 'A standard disk.'),
    costLine('Dataflow Streaming Engine', 50, 'GB processed', 0.018),
    costLine(
      'Cloud Monitoring API',
      8.76,
      'million time series read',
      0.5,
      'One thousand of them, every five minutes.'
    ),
    costLine('Pub/Sub', 0.0163, 'TiB', 40, 'One KB for each of them, once in and once out.'),
    costLine('BigQuery storage', 40, 'GB', 0.023, 'Thirteen months.'),
    costLine('BigQuery queries', 1, 'TiB read', 6.25, 'The alerts, the daily job and the report.'),
    costLine(
      'Cloud Run vCPUs',
      7.1,
      'blocks of 100,000 vCPU-seconds',
      1.8,
      'About 385 runs a day of one minute, most of them the collector, and one of five minutes.'
    ),
    costLine('Cloud Run memory', 3.55, 'blocks of 100,000 GB-seconds', 0.2, '512 MB for each run.'),
    costLine('Cloud Scheduler', 3, 'jobs', 0.1),
    costLine('Cloud Logging', 2, 'GB', 0.5),
  ],
  assumptions: [
    'The example watches 1,000 time series. That is, for example, 250 machines with four metrics each.',
    'The amount of data that Streaming Engine processes is a guess for this example. Read the real number on the page of the job.',
    'No free tier is counted.',
    'Not listed: the secret, the images, the network logs, the writes to BigQuery and the machine that starts the pipeline. Together they are small change at this size.',
    'List prices in US dollars, before tax and before any discount you have.',
  ],
  optimizations: [
    'Run the pipeline once an hour as a batch when an hour of delay is fine. The worker that never stops is most of this bill.',
    'Collect every 15 minutes in place of every five. That cuts the reads from Cloud Monitoring and the runs of the collector to a third.',
    'Watch only the services that cost you the most. The rest can wait for the billed cost.',
    'Commit to a year of Dataflow streaming once the pipeline has proved useful. A vCPU then costs $0.0552 an hour in place of $0.069.',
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
