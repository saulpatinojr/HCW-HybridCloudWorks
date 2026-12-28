/**
 * The deep dive of "BigQuery Data Lake": its services, its Well-Architected
 * assessment, how to build it and what it costs.
 *
 * Loaded only when somebody opens the design (see ../../index.js). What every
 * field means: docs/content/design-details.md.
 */
import terraformCode from './main.tf?raw';
import {
  GCP_PRICES,
  GCP_TERRAFORM_CHECKED,
  costLine,
  gCost,
  gOperations,
  gPerformance,
  gReliability,
  gSecurity,
  gSustainability,
  gcpAssessment,
  iconsOf,
} from '@/lib/designDetails/authoring';

const DOCS = 'https://docs.cloud.google.com';
const icon = iconsOf('gcp');

// The `steps` of a service are the numbers of "How it works" it takes part in.
const serviceDetails = [
  {
    id: 'cloud-storage',
    name: 'Cloud Storage',
    icon: icon('cloud-storage'),
    steps: [1, 2, 3],
    summary:
      'Keeps the raw files as they came, in a folder for each day. When something goes wrong later on, the table can be made again from them.',
    settings: [
      'The systems that bring files may add them. They can’t read, change or delete one.',
      'After 90 days a file moves to Coldline. Keeping it there costs a fifth, and reading it costs $0.02 for each GiB.',
      'A file that was replaced or deleted can be brought back for 30 days.',
      'Public access is blocked, and every file is encrypted with your own key.',
      'No rule deletes raw files. Add one when you know how long you have to keep them.',
    ],
    docs: {
      label: 'Lifecycle rules of a bucket',
      url: `${DOCS}/storage/docs/lifecycle`,
    },
  },
  {
    id: 'knowledge-catalog',
    name: 'Knowledge Catalog (formerly Dataplex)',
    icon: icon('data-analytics'),
    steps: [2],
    summary:
      'Writes down what is in the lake, so people can search for it, and checks every morning if the orders of yesterday can be trusted.',
    settings: [
      'At 01:00 UTC it looks through the raw files and lists them as tables in BigQuery.',
      'At 04:00 UTC it describes the values in the new rows, such as how many are empty. It skips the email address.',
      'At 05:00 UTC it runs three checks: yesterday is there, no order is there twice, and no amount is missing or below zero.',
      'When a check fails, you get an email. That is also how you hear that the load did not work.',
      'Each scan reads one day and not the whole table, which keeps its price low.',
    ],
    docs: {
      label: 'Automatic data quality',
      url: `${DOCS}/knowledge-catalog/docs/use-auto-data-quality`,
    },
  },
  {
    id: 'bigquery',
    name: 'BigQuery',
    icon: icon('bigquery'),
    steps: [2, 3, 4],
    summary:
      'Holds the clean table and runs the SQL. There is no server, and a query is billed by how much it reads.',
    settings: [
      'At 02:00 UTC the files of the day before are loaded, which is free. At 03:00 UTC one SQL query cleans them and puts them into the table.',
      'The table has a partition for each day. A query that does not say which days it wants is refused.',
      'Three datasets: one for the load, one for the clean table, and one for the views. Each has its own short list of who may use it.',
      'The dataset with the views is authorized. So a view may read the clean table, and the analyst who asks can’t.',
      'A table can go back to any moment of the last seven days.',
    ],
    docs: {
      label: 'Partitioned tables',
      url: `${DOCS}/bigquery/docs/partitioned-tables`,
    },
  },
  {
    id: 'policy-tags',
    name: 'Policy tags',
    icon: icon('security-identity'),
    steps: [3, 4],
    summary:
      'A label on a column that holds personal data. It closes that column to everybody who was not named, even when they may read the rest of the table.',
    settings: [
      'One tag, personal-data, on the email address of the customer.',
      'One group of people may read it, and so may the account that writes the table.',
      'Everybody else gets an error when a query asks for that column, and an answer when it does not.',
      'It works through a view too. If you add the email address to a view, the tag still decides.',
      'If you want an empty value in place of the error, add a data masking rule to the tag.',
    ],
    docs: {
      label: 'Column-level access control',
      url: `${DOCS}/bigquery/docs/column-level-security-intro`,
    },
  },
  {
    id: 'cloud-kms',
    name: 'Cloud KMS',
    icon: icon('security-identity'),
    steps: [1, 3],
    summary:
      'Holds the key that encrypts the files and the tables. Google encrypts everything anyway. With a key of your own, you decide when it can no longer be used.',
    settings: [
      'One key for the bucket and all three datasets, in the same region as the data.',
      'A new version every 90 days. Old versions stay, because older data still needs them, and each costs $0.06 a month.',
      'Only three service accounts of Google may use it: those of Cloud Storage, BigQuery and Knowledge Catalog.',
      'Terraform refuses to destroy it. Without the key, nobody can read the data again.',
    ],
    docs: {
      label: 'Your own keys in BigQuery',
      url: `${DOCS}/bigquery/docs/customer-managed-encryption`,
    },
  },
  {
    id: 'looker',
    name: 'Looker',
    icon: icon('looker'),
    steps: [4],
    summary:
      'Where analysts look at the numbers. A measure such as revenue is described once, and every report uses that description.',
    settings: [
      'The Terraform file does not build it. Google sells Looker with a yearly contract and gives the price on request.',
      'Connect it to the dataset with the views, and to nothing else.',
      'Choose OAuth for the connection. Then every query runs as the person who asks, and BigQuery applies the rights of that person.',
      'With one shared service account, BigQuery would see the same user for everybody, and could not tell your analysts apart.',
      'If you have no Looker, analysts can query the same views in the BigQuery console.',
    ],
    docs: {
      label: 'Connect Looker to BigQuery',
      url: `${DOCS}/looker/docs/db-config-google-bigquery`,
    },
  },
];

const waf = gcpAssessment('2026-12-28', [
  gOperations(
    1,
    'partly',
    'Three checks run every morning and an email says when one fails. No target says by which hour the new day has to be ready, and nobody watches the quotas.'
  ),
  gOperations(
    3,
    'partly',
    'Everything carries a label, a budget sends an email, and nothing has to be scaled by hand. The cost is not split by team, and nobody is asked to review it.'
  ),
  gOperations(
    4,
    'partly',
    'The whole lake and its SQL are in one file that you can review and take back. No pipeline applies it, and a change to the query is not tested before it runs.'
  ),
  gSecurity(
    1,
    'met',
    'Google runs every part, so there is no server to patch. The dataset, the view and the policy tag each hold back a mistake in the other, and all data is encrypted with your own key and sent over TLS.'
  ),
  gSecurity(
    2,
    'partly',
    'Sources can only add files, and analysts can only read views. There is no VPC Service Controls perimeter, so somebody with a stolen sign-in can use it from anywhere.'
  ),
  gSecurity(
    3,
    'partly',
    'The rights are in a file that can be reviewed before it is applied. No organization policy and no automatic check stops a change that opens too much.'
  ),
  gSecurity(
    4,
    'open',
    'BigQuery logs who asked what. Nothing here reads those logs, looks for a strange download or tells anybody about one.'
  ),
  gSecurity(
    7,
    'partly',
    'The data stays in one region, and the known personal column is closed. The raw files hold the same addresses without a tag, nothing looks for other personal data, and nothing is deleted after a time.'
  ),
  gReliability(
    2,
    'open',
    'How long you can be without the lake, and how much of it you can lose, is not written down.'
  ),
  gReliability(
    3,
    'partly',
    'BigQuery keeps each table in two zones and moves queries when one fails. There is no copy in a second region.'
  ),
  gReliability(
    4,
    'met',
    'Every part is a managed service that grows with the data. The parts share no state but the files and the tables.'
  ),
  gReliability(
    5,
    'partly',
    'A load that failed shows up as a missing day at 05:00, by email. Nothing measures how long queries take or how many of them fail.'
  ),
  gReliability(
    6,
    'partly',
    'When a night goes wrong, the days before it can still be read, and running it again does no harm. Many heavy queries at once slow each other down, and nothing holds them back.'
  ),
  gReliability(
    8,
    'partly',
    'Files come back for 30 days and tables for seven, and the table can be made again from the files. No restore has been tried, and there is no copy anywhere else.'
  ),
  gCost(
    1,
    'partly',
    'Everything is paid by use, so a quiet lake costs little more than its storage. What a report or a team costs is not worked out.'
  ),
  gCost(
    2,
    'partly',
    'The price of each part is on this page, and labels and a budget are set. No report goes to the people who cause the cost.'
  ),
  gCost(
    3,
    'partly',
    'Old files move to a cheaper class, and a query has to name its days. A limit on what people may read in a day is left to you, and the usual one of 200 TiB costs more than $1,200.'
  ),
  gCost(
    4,
    'open',
    'Nobody is asked to look for the most expensive queries, and nothing sorts them out for you.'
  ),
  gPerformance(
    1,
    'partly',
    'The table is split by day and sorted by country and customer, for the questions people are likely to ask. No target says how fast an answer has to be.'
  ),
  gPerformance(
    2,
    'met',
    'BigQuery takes the computers for a query when it starts, and gives them back when it ends. There is no size to choose.'
  ),
  gPerformance(
    3,
    'met',
    'Files, table and views are separate. You can change how data is loaded without touching a report, as long as the view keeps its columns.'
  ),
  gPerformance(
    4,
    'open',
    'There is no goal for the speed of a query, no alert for a slow one and no time set aside to improve them.'
  ),
  gSustainability(
    1,
    'partly',
    'Google counts Iowa as a low-carbon region, with 88% carbon-free energy. No policy keeps other regions out, and the hour of the nightly work was not chosen for clean energy.'
  ),
  gSustainability(
    3,
    'met',
    'No computer waits for work. The load, the query and the scans run once a night, each for one day of data.'
  ),
  gSustainability(
    5,
    'partly',
    'Tables are stored by column, old files get colder, and there is one copy in one region. The raw files stay for ever, next to a table that holds the same orders.'
  ),
]);

const deploymentSteps = [
  'In a project with billing, turn on two APIs by hand, because Terraform needs them before it can start: gcloud services enable cloudresourcemanager.googleapis.com serviceusage.googleapis.com.',
  'Make two Google groups: one for your analysts, and one for the few people who may see personal data. You need to be an owner of the project and allowed to manage budgets on the billing account.',
  'Save the file as main.tf and fill in its variables. Run terraform plan, read it, and then run terraform apply.',
  'Have a source put one day of orders under orders/, in a folder such as dt=2027-01-31. The files end in .json and hold one order on each line, with the columns of the file.',
  'Wait for the night, or open Data transfers in BigQuery and run the load for the day after the folder. When it is done, run the query for that day too.',
  'Sign in as an analyst. Count the orders of that day in the view. Then try to read the table itself. It has to be refused.',
  'As a person from the other group, read the email address in the table. Then take yourself out of the group and check that the same query fails.',
  'Set a limit on what one person may read in a day. It is the BigQuery quota QueryUsagePerUserPerDay, under IAM & Admin, Quotas & System Limits. Start with 1 TiB. It is not in the file, because it counts for the whole project.',
  'Connect Looker to the dataset with the views, with OAuth, so that everybody asks as themselves. Buying Looker, and the first model of your data in it, is work for people.',
  'Change the columns, the query and the checks to fit your own data. The columns are written down once at the top, and named again in the query and in the view.',
];

const costAnalysis = {
  region: 'Iowa (us-central1)',
  checkedOn: '2026-12-28',
  source: GCP_PRICES,
  lines: [
    costLine('Raw files of the last 90 days', 450, 'GiB', 0.02, 'Cloud Storage, Standard class.'),
    costLine('Raw files older than 90 days', 150, 'GiB', 0.004, 'The same bucket, Coldline class.'),
    costLine(
      'Table days changed in the last 90 days',
      300,
      'GiB',
      0.023,
      'BigQuery active storage, by the size before compression.'
    ),
    costLine(
      'Table days not changed for 90 days',
      100,
      'GiB',
      0.016,
      'BigQuery gives this price by itself.'
    ),
    costLine(
      'Queries',
      3,
      'TiB read',
      6.25,
      'What your analysts read, and about a third of a TiB for the nightly query.'
    ),
    costLine(
      'Checks and descriptions of the table',
      15,
      'DCU hours',
      0.089,
      'Knowledge Catalog, premium processing. The hours are an estimate for 60 small scans.'
    ),
    costLine(
      'Listing the raw files',
      10,
      'DCU hours',
      0.06,
      'Knowledge Catalog, standard processing. The hours are an estimate for 30 scans.'
    ),
    costLine(
      'Versions of the key',
      5,
      'versions',
      0.06,
      'After the first year, with a new one every 90 days.'
    ),
  ],
  assumptions: [
    'Not included, and likely the largest part if you buy it: Looker. Google does not publish its price, so ask for a quote.',
    'The lake is four months old and holds 1,000 GiB. Every day brings 5 GiB of raw files, which become 3.3 GiB in the table.',
    'Google gives the first TiB of queries, 10 GiB of tables and 100 hours of standard processing for free each month. Nothing is taken off for that here.',
    'How many DCU hours a scan takes depends on your data, and Google gives no way to work it out before. Read the real number from your first bill.',
    'Under a dollar in all, so not listed: moving files to Coldline, reading and writing files, using the key, and the entries in the catalog.',
    'List prices in US dollars, before tax and before any discount you have.',
  ],
  optimizations: [
    'Name the days and the columns you want in every query. SELECT * reads and bills every column.',
    'Put a daily total in a small table of its own when many reports ask for it. Reading that costs next to nothing.',
    'Delete raw files once you are sure you won’t need them again. They grow by 5 GiB a day here.',
    'Compare with BigQuery capacity pricing when queries run all day. It bills computing time and not what a query reads.',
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
