/**
 * The deep dive of "Multi-Cloud Cost Optimization": its services, its
 * assessment against the FinOps Framework, how to build it and what it costs.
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

const GOOGLE = 'https://docs.cloud.google.com';
const icon = iconsOf('gcp');

// The `steps` of a service are the numbers of "How it works" it takes part in.
const serviceDetails = [
  {
    id: 'aws-data-exports',
    name: 'AWS Data Exports',
    icon: iconsOf('aws')('cost-and-usage-report'),
    steps: [1],
    summary:
      'Writes the cost of your whole AWS organization to a bucket in Amazon S3, in the FOCUS format. A second export adds what AWS thinks you could shrink or remove.',
    settings: [
      'A person makes both exports in the Billing and Cost Management console of the management account. An export made in a member account holds only that account.',
      'The first one is “FOCUS 1.2 with AWS columns”, by the day, as Parquet, and set to overwrite the older file.',
      'The second one is “Cost optimization recommendations”. AWS keeps every version of that one, because it cannot overwrite it.',
      'AWS refreshes the files at least once a day. It can still change a month for two weeks after that month ends.',
      'One role in AWS lets this design read the bucket. It trusts one Google service account, so there is no access key.',
    ],
    docs: {
      label: 'FOCUS 1.2 with AWS columns',
      url: 'https://docs.aws.amazon.com/cur/latest/userguide/table-dictionary-focus-1-2-aws.html',
    },
  },
  {
    id: 'azure-cost-management',
    name: 'Azure Cost Management',
    icon: iconsOf('azure')('cost-export'),
    steps: [1],
    summary:
      'Writes the month’s Azure costs so far to Blob Storage every day, with billed and amortized cost in the same file.',
    settings: [
      'A person makes the export in the Azure portal: “Cost and usage details (FOCUS)”, every day, as Parquet.',
      'Its FOCUS 1.2 version is still called 1.2-preview. Version 1.0 is there too, and the pipeline can take either.',
      'It needs an Enterprise Agreement or a Microsoft Customer Agreement. Older pay-as-you-go accounts cannot export FOCUS.',
      'Every file comes with a list of its parts, manifest.json. The pipeline reads the parts that the newest list names, and no others.',
      'What Azure Advisor suggests is not in this file. The weekly job has to ask Advisor for it.',
    ],
    docs: {
      label: 'Create and manage Cost Management exports',
      url: 'https://learn.microsoft.com/en-us/azure/cost-management-billing/costs/tutorial-improved-exports',
    },
  },
  {
    id: 'cloud-billing-export',
    name: 'Cloud Billing export',
    icon: icon('management-tools'),
    steps: [1],
    summary:
      'Writes Google Cloud’s own costs straight to BigQuery in the FOCUS format, through the day.',
    settings: [
      'A person switches on “FOCUS usage cost” in the Billing console. Terraform cannot do that. Google calls this export a preview.',
      'Google makes a dataset for it that you can read and not change. Its name starts with gcp_billing_immutable_.',
      'Google says which columns of FOCUS 1.0 to 1.2 it fills. Some are missing, so the shared table allows empty ones.',
      'Google promises no time for the data to arrive.',
      'With the dataset in the US or EU multi-region, last month is filled in too. In a single region, data starts on the day you switch it on.',
      'Google removes rows from it after two years. Your own table keeps them.',
    ],
    docs: {
      label: 'Set up the FOCUS export',
      url: `${GOOGLE}/billing/docs/how-to/export-data-bigquery-focus-setup`,
    },
  },
  {
    id: 'cloud-storage',
    name: 'Cloud Storage',
    icon: icon('cloud-storage'),
    steps: [1, 2],
    summary:
      'Holds the files from AWS and Azure, and the tag dictionary: a small table that says which tag names mean the same thing.',
    settings: [
      'Storage Transfer Service fetches the changed files at 06:00 UTC. It signs in to AWS and Azure with a short-lived token, so no key is stored.',
      'The dictionary is a CSV file. It maps names such as CostCenter and cost-center to one column. You edit it in the bucket.',
      'The files of AWS and Azure are deleted after 90 days. By then their rows are in BigQuery.',
      'A file that was replaced stays for a week, and so does an older dictionary.',
      'The bucket cannot be made public.',
    ],
    docs: {
      label: 'Transfers from Amazon S3',
      url: `${GOOGLE}/storage-transfer/docs/source-amazon-s3`,
    },
  },
  {
    id: 'dataflow',
    name: 'Dataflow',
    icon: icon('data-analytics'),
    steps: [2],
    summary:
      'Reads the three exports once a day, turns them into the same FOCUS 1.2 columns, and fills four columns from the tags: cost center, environment, owner and application.',
    settings: [
      'The pipeline is code that you write, in Python with Apache Beam. This design starts it and gives it what it needs.',
      'Cloud Scheduler starts it at 08:00 UTC. A second one cannot start while the first is running.',
      'One worker with 2 vCPUs and 8 GB, and a second one when there is a lot to read.',
      'The worker has no address on the internet. Everything it needs has to be in the container image.',
      'A provider sends the whole month again each day. So the pipeline replaces the rows of a month, and does not add to them.',
    ],
    docs: {
      label: 'Dataflow Flex Templates',
      url: `${GOOGLE}/dataflow/docs/guides/templates/configuring-flex-templates`,
    },
  },
  {
    id: 'bigquery',
    name: 'BigQuery',
    icon: icon('bigquery'),
    steps: [3],
    summary:
      'Keeps one table with every charge of all three clouds, a small one with daily totals, and one with the advice.',
    settings: [
      'Each row keeps both numbers: what was billed, and the amortized cost, which spreads a prepaid commitment over the days it covers.',
      'The table is split by the day of the charge. A query that does not name its days gets an error and costs nothing.',
      'Amounts stay in the currency of the bill. Nothing converts them, so do not add up two currencies.',
      'Terraform refuses to delete the tables.',
      'Your FinOps group can read everything in it. A limit for each team is not built.',
    ],
    docs: {
      label: 'Require a filter on a partitioned table',
      url: `${GOOGLE}/bigquery/docs/querying-partitioned-tables`,
    },
  },
  {
    id: 'data-studio',
    name: 'Data Studio',
    icon: icon('looker'),
    steps: [3],
    summary:
      'Shows spend by team and by cloud. You build the report yourself, on the small table with daily totals.',
    settings: [
      'It was called Looker Studio until April 2026. The diagram shows it with the sign of the Looker family. The product Looker is another one, with a price of its own.',
      'It costs nothing. The queries behind it are billed to the project you pick.',
      'People who open the report see it with the access of the person who made it. Share it with the people who may see every team’s cost.',
      'It keeps an answer for 12 hours by default, which suits numbers that change once a day.',
    ],
    docs: {
      label: 'Connect to BigQuery',
      url: `${GOOGLE}/data-studio/connect-to-google-bigquery`,
    },
  },
  {
    id: 'cloud-run',
    name: 'Cloud Run',
    icon: icon('cloud-run'),
    steps: [4],
    summary:
      'Runs the weekly job. It gathers what each cloud says is idle or too large, adds commitments that nobody uses, and tells the owners.',
    settings: [
      'It starts on Mondays at 12:00 UTC. The code is yours.',
      'It reads the recommendations of AWS from the bucket and those of Google Cloud from BigQuery. A bill alone cannot show that a machine is idle.',
      'For Azure it has to ask Azure Advisor. That needs an app registration in Azure, which is not part of this design.',
      'Each finding becomes a row in the advice table and a line in your chat. The address of the chat is a secret in Secret Manager.',
      'It can read costs and write advice. It has no access to any workload, so it cannot stop or resize one.',
    ],
    docs: {
      label: 'Run a job on a schedule',
      url: `${GOOGLE}/run/docs/execute/jobs-on-schedule`,
    },
  },
];

const waf = finopsAssessment('2026-12-28', [
  capability(
    'data-ingestion',
    'partly',
    'Three providers arrive every day and end up in one FOCUS version. Nothing holds the rows against an invoice, and nobody is told when a file is missing.'
  ),
  capability(
    'allocation',
    'partly',
    'Different tag names become the same four columns, so a cost has an owner in every cloud. Costs without a tag stay without one, and shared costs are not split.'
  ),
  capability(
    'reporting-analytics',
    'partly',
    'One small table feeds a report by team and by cloud, and the full table answers other questions. The report does not say when a provider’s data is late.'
  ),
  capability(
    'anomaly-management',
    'open',
    'Nothing compares a day with the days before it. The data for that is here, one day late.'
  ),
  capability(
    'forecasting',
    'open',
    'The table keeps the past, which a forecast needs. Nothing works out where the month or the year is heading.'
  ),
  capability(
    'budgeting',
    'open',
    'The one budget here is for this project itself. What each team planned to spend is not in the table.'
  ),
  capability(
    'kpis-benchmarking',
    'partly',
    'The advice table records what was suggested and what the owner decided, so you can count how much is followed. No target is set, and teams are not compared.'
  ),
  capability(
    'unit-economics',
    'open',
    'There are costs and no business numbers next to them, such as orders or customers.'
  ),
  capability(
    'usage-optimization',
    'partly',
    'Every week the owners get a list of idle and oversized resources. Azure’s part needs work of your own, and nobody measures what a change brought.'
  ),
  capability(
    'rate-optimization',
    'partly',
    'The table spreads commitments over their days and shows the unused part where a provider reports it. Azure leaves that column empty for now, and no purchase is worked out.'
  ),
  capability(
    'sustainability',
    'open',
    'AWS can export carbon figures as well, and this design does not load them. No other cloud’s are here either.'
  ),
  capability(
    'governance-policy-risk',
    'open',
    'Missing tags show up after the money is spent. No rule refuses a resource without them.'
  ),
  capability(
    'invoicing-chargeback',
    'partly',
    'Billed cost is kept beside amortized cost, with the invoice number where a provider gives one. Comparing the two with the invoice and charging the teams is left to you.'
  ),
  capability(
    'automation-tools-services',
    'partly',
    'Fetching, converting, matching and advising run by themselves. What the design is meant to bring is not written down, so nobody can say if it paid off.'
  ),
]);

const deploymentSteps = [
  'Make an empty project with billing, and switch on two APIs by hand: Service Usage and Cloud Resource Manager. Terraform switches on the others.',
  'Write the two programs: the pipeline that converts and loads, and the weekly job. Push them to an Artifact Registry repository in this project and region.',
  'In the Google Cloud Billing console, switch on the “FOCUS usage cost” export and pick this project. You have to be a Billing Account Administrator or Costs Manager, and BigQuery Admin and Project IAM Admin in the project. It can take a few hours for the dataset to fill, and up to five days to catch up.',
  'Save the file as main.tf, fill in its variables, and leave aws_export and azure_export out for now. Run terraform apply and note the output transfer_identity.',
  'In the AWS console, make the two exports into one bucket. Then make a role with a custom trust policy for accounts.google.com that names the number from transfer_identity, and let it read and list only that bucket.',
  'In the Azure portal, make the FOCUS export into a storage account. Then make an app registration with a federated credential: issuer https://accounts.google.com, and the same number as the subject. Give it a role that may read the blobs of that container.',
  'Fill in aws_export, azure_export and google_focus_dataset, and apply again.',
  'Open Active Assist in the Google Cloud console and export the recommendations of your organization to the dataset google_recommendations. The first ones arrive after two days.',
  'Put your own tag names in tags/tag-dictionary.csv, and the address of your chat channel in the secret from the output webhook_secret.',
  'The next day, compare the total of one full month with the invoice of each provider. Do this before anybody relies on the table.',
  'Build the report in Data Studio on the table daily_cost. Then start the weekly job once by hand and read its advice before it goes to the owners.',
];

const costAnalysis = {
  region: 'Iowa (us-central1)',
  checkedOn: '2026-12-28',
  source: GCP_PRICES,
  lines: [
    costLine(
      'Dataflow vCPUs, batch',
      30.4,
      'vCPU-hours',
      0.056,
      'One worker with 2 vCPUs, half an hour a day.'
    ),
    costLine('Dataflow memory', 0.122, 'thousand GB-hours', 3.557, 'The same worker, with 8 GB.'),
    costLine(
      'BigQuery queries',
      2,
      'TiB read',
      6.25,
      'About 200 questions a month that each read one full month.'
    ),
    costLine('BigQuery storage, active', 30, 'GB', 0.023, 'The last three months.'),
    costLine(
      'BigQuery storage, long-term',
      100,
      'GB',
      0.016,
      'The ten months before those. The price drops when a day has not changed for 90 days.'
    ),
    costLine('Cloud Storage', 50, 'GB', 0.02, 'Compressed files, with a week of older versions.'),
    costLine('Cloud Scheduler', 2, 'jobs', 0.1),
    costLine('Cloud Logging', 1, 'GB', 0.5),
  ],
  assumptions: [
    'The three bills together have about 10 million lines a month, which is 10 GB in the table. The table holds 13 months.',
    'No free tier is counted. BigQuery gives each billing account the first TiB of queries every month for free, which would halve that line.',
    'What AWS and Azure charge for files that leave them is not in here. Only changed files are fetched, once a day.',
    'Storage Transfer Service adds no charge for these transfers. Google does not charge for storing its own FOCUS export.',
    'Not listed: the weekly job, the secret, the images, the network logs and the machine that starts each Dataflow job. Together they are small change at this size.',
    'List prices in US dollars, before tax and before any discount you have.',
  ],
  optimizations: [
    'Point reports at daily_cost and not at the full table. Questions are the largest line here.',
    'Pick only the columns you need. BigQuery bills the columns a query reads, and LIMIT does not make that less.',
    'Set a daily limit for queries in the project, so that one mistake cannot use up the month.',
    'Use FlexRS when the table may be ready a few hours later. Dataflow then picks the moment to start, within six hours, and a vCPU costs $0.0336 an hour in place of $0.056.',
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
