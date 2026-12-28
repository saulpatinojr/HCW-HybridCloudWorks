/**
 * The deep dive of "Data Lake Architecture": its services, its
 * Well-Architected assessment, how to build it and what it costs.
 *
 * Loaded only when somebody opens the design (see ../../index.js). What every
 * field means: docs/content/design-details.md.
 */
import terraformCode from './main.tf?raw';
import {
  AWS_PRICES,
  AWS_TERRAFORM_CHECKED,
  awsAssessment,
  costLine,
  costs,
  iconsOf,
  ops,
  perf,
  rel,
  sec,
  sus,
} from '@/lib/designDetails/authoring';

const DOCS = 'https://docs.aws.amazon.com';
const icon = iconsOf('aws');

// The `steps` of a service are the numbers of "How it works" it takes part in.
const serviceDetails = [
  {
    id: 's3',
    name: 'Amazon S3',
    icon: icon('s3'),
    steps: [1, 2, 4, 5],
    summary:
      'Holds all the data. One bucket has a prefix for each stage: bronze for files as they arrived, silver for clean rows, gold for totals.',
    settings: [
      'Every file is encrypted with one AWS KMS key of your own. A connection without TLS is refused.',
      'All four blocks on public access are on for the bucket.',
      'The systems that bring data may add files under bronze, and do nothing else.',
      'A file that was replaced or deleted can be brought back for 30 days.',
      'A second, small bucket holds the code of the job, and an access log that is kept for 90 days.',
    ],
    docs: {
      label: 'Encryption with AWS KMS keys in Amazon S3',
      url: `${DOCS}/AmazonS3/latest/userguide/UsingKMSEncryption.html`,
    },
  },
  {
    id: 'glue-job',
    name: 'AWS Glue ETL job',
    icon: icon('glue'),
    steps: [2],
    summary:
      'Turns one day of raw files into clean tables every night. It drops duplicates, writes the rows as Parquet, and adds up the totals.',
    settings: [
      'Starts at 02:00 UTC and works on the day before. Start it by hand with a DAY to do another day again.',
      'It writes a whole day from nothing, so running it twice gives the same tables.',
      'Glue 6.0 with two G.1X workers, the smallest a Spark job takes.',
      'It uses the Flex class: spare capacity at a lower price, which may start later.',
      'It stops after 60 minutes, and a failed run is tried once more.',
    ],
    docs: {
      label: 'Job properties for Spark jobs',
      url: `${DOCS}/glue/latest/dg/add-job.html`,
    },
  },
  {
    id: 'glue-crawler',
    name: 'AWS Glue crawler',
    icon: icon('glue-crawler'),
    steps: [2],
    summary:
      'Looks at the raw files and writes down what columns they have, so you can query them without describing them yourself.',
    settings: [
      'Starts at 01:00 UTC and looks only at folders that are new since its last run.',
      'It reads the bronze prefix only. The curated tables are described in the Terraform file.',
      'When the columns of the raw files change, it says so in its log and leaves the table as it was.',
    ],
    docs: {
      label: 'Crawl only new folders',
      url: `${DOCS}/glue/latest/dg/incremental-crawls.html`,
    },
  },
  {
    id: 'glue-data-catalog',
    name: 'AWS Glue Data Catalog',
    icon: icon('glue-data-catalog'),
    steps: [3, 4],
    summary:
      'The list of tables: which columns each one has and where its files are. Athena reads it before it reads any data.',
    settings: [
      'Two databases, lake_raw for what the crawler finds and lake_curated for what the job writes.',
      'Every table has a folder for each day. A query that names its days reads only those folders.',
      'For the curated tables, Athena works out the folders from a rule, so a new day is there as soon as its files are.',
    ],
    docs: {
      label: 'The Data Catalog and crawlers',
      url: `${DOCS}/glue/latest/dg/catalog-and-crawler.html`,
    },
  },
  {
    id: 'lake-formation',
    name: 'AWS Lake Formation',
    icon: icon('lake-formation'),
    steps: [3, 4],
    summary:
      'Decides who may read which table. It opens the files for Athena one query at a time, so your analysts have no rights on the bucket.',
    settings: [
      'Your analysts may read the curated tables. They can’t read the raw ones.',
      'The crawler may make tables in lake_raw, and nowhere else.',
      'A new database is closed until somebody is let in.',
      'Its settings are for the whole account and region. The file replaces the list of administrators, so name everybody who is on it now.',
      'Somebody who has S3 rights on the bucket goes past these rules. Give those to nobody.',
    ],
    docs: {
      label: 'How Lake Formation controls access to the files',
      url: `${DOCS}/lake-formation/latest/dg/access-control-underlying-data.html`,
    },
  },
  {
    id: 'athena',
    name: 'Amazon Athena',
    icon: icon('athena'),
    steps: [4],
    summary:
      'Runs the SQL of your analysts on the files in S3. There is no server, and a query is billed by how much it reads.',
    settings: [
      'A workgroup of its own, lake-analysts, whose settings a user can’t change.',
      'A query is stopped once it has read 100 GB, which is about 50 cents.',
      'Engine version 3 is named in the file, because the price for each TB and the limit belong to it.',
      'Athena keeps results itself for 24 hours, encrypted and free, so there is no results bucket.',
    ],
    docs: {
      label: 'Data usage limits in Athena',
      url: `${DOCS}/athena/latest/ug/workgroups-setting-control-limits-cloudwatch.html`,
    },
  },
  {
    id: 's3-intelligent-tiering',
    name: 'S3 Intelligent-Tiering',
    icon: icon('s3-intelligent-tiering'),
    steps: [5],
    summary:
      'Makes files cheaper to keep the longer nobody reads them, and brings them back when somebody does. Queries work the same on all of them.',
    settings: [
      'A lifecycle rule moves every new file of 128 KB or more into it.',
      'After 30 days without a read, a file costs about half as much. After 90 days, about a sixth.',
      'The two archive tiers stay off. Athena can’t read a file in them until it has been restored.',
      'Reading an older file costs nothing extra. It then counts as new again, at the full price.',
    ],
    docs: {
      label: 'How S3 Intelligent-Tiering works',
      url: `${DOCS}/AmazonS3/latest/userguide/intelligent-tiering-overview.html`,
    },
  },
];

const waf = awsAssessment('2026-12-28', [
  ops(
    2,
    'Learn from what you measure',
    'open',
    'The job writes logs and Athena reports how much each query reads. No goal is set, such as the hour yesterday has to be ready by, and there is no dashboard.'
  ),
  ops(
    3,
    'Change it through a pipeline',
    'partly',
    'The whole lake and the code of the job are in one file that you can review. No pipeline tests a change to it before it runs.'
  ),
  ops(
    4,
    'Lower the risk of a release',
    'open',
    'New job code works on the real tables from its first night. There is no second lake to try it in.'
  ),
  ops(
    6,
    'Respond to events',
    'open',
    'A job or a crawler that fails tells nobody. The only email this design sends is about the budget.'
  ),
  sec(
    2,
    'Manage who signs in',
    'partly',
    'People and jobs use roles with short-lived credentials, and there is no password anywhere. Where your analysts sign in, and who checks that list, is outside this design.'
  ),
  sec(
    3,
    'Limit who can do what',
    'met',
    'Sources may only add raw files, the job may only write curated ones, and analysts may only read curated tables. Lake Formation holds those table rights in one place, and public access is blocked.'
  ),
  sec(
    4,
    'Detect security events',
    'partly',
    'The lake has an access log for 90 days, and the job and the crawler write encrypted logs. Nothing reads them and raises an alarm.'
  ),
  sec(
    5,
    'Protect the network',
    'open',
    'There is no network here. Every service answers on its public AWS address, and only the identity of the caller is checked.'
  ),
  sec(
    7,
    'Classify the data',
    'open',
    'Nothing here says which columns are about people, and nothing looks for them. Decide that before you let more people in.'
  ),
  sec(
    8,
    'Protect data at rest',
    'met',
    'Every file in the lake is encrypted with a key of your own that changes each year, and the bucket refuses a weaker kind. Only roles that were given the key can use it.'
  ),
  sec(
    9,
    'Protect data in transit',
    'met',
    'Both buckets refuse a connection without TLS, and every caller signs its requests. There is no certificate for you to renew.'
  ),
  rel(
    1,
    'Know the service limits',
    'open',
    'Glue and Athena limit how much may run at the same time. The limits are not listed here, and nothing watches them.'
  ),
  rel(
    4,
    'Prevent failures between parts',
    'met',
    'Each part leaves its files in S3 and the next one picks them up, so none waits for another. Doing a day twice gives the same result.'
  ),
  rel(
    5,
    'Withstand failures between parts',
    'partly',
    'A failed run is tried once more, and both the job and a query have a limit. A file that arrives after the job has run is not picked up until somebody runs that day again.'
  ),
  rel(
    6,
    'Monitor the resources',
    'partly',
    'The job, the crawler and Athena all report what they do. Nothing checks that yesterday’s folder is there, and nobody is told when it is not.'
  ),
  rel(
    7,
    'Adapt to demand',
    'partly',
    'S3 and Athena grow by themselves. The job always has two workers, so a day that is much larger takes longer and may reach the limit of an hour.'
  ),
  rel(
    9,
    'Back up the data',
    'partly',
    'Old versions are kept for 30 days, and the curated tables can be made again from the raw files. The raw files themselves have no copy outside this bucket.'
  ),
  rel(
    10,
    'Isolate faults',
    'met',
    'S3 keeps the files in several availability zones, and no part of this design is tied to one server. The two stages of the data are kept apart.'
  ),
  rel(
    13,
    'Plan for a disaster',
    'open',
    'There is one region and no copy in another. How long you can be without the lake, and how much you can lose, is not written down.'
  ),
  perf(
    1,
    'Agree on what is fast enough',
    'open',
    'No target says how long a query may take or when the new day has to be ready.'
  ),
  perf(
    2,
    'Choose the compute',
    'partly',
    'The job and the queries get their machines only while they run. The size of the job is a guess for 5 GB a day, so measure your own first runs.'
  ),
  perf(
    3,
    'Choose the data store',
    'partly',
    'Parquet and a folder for each day let Athena skip most of the data. It can’t reuse the answer to an earlier query, because results it keeps itself don’t allow that.'
  ),
  costs(
    1,
    'Manage the money',
    'partly',
    'A budget emails you at 80% spent and at 100% forecast. There is no goal, such as a cost for each query.'
  ),
  costs(
    2,
    'Watch cost and use',
    'partly',
    'Everything has a Project tag, and Athena reports what the workgroup reads. The cost is not split by team.'
  ),
  costs(
    3,
    'Retire what you don’t need',
    'partly',
    'Old versions and the access log are deleted on a schedule, and files nobody reads get cheaper. Raw files are kept for ever until you add a rule.'
  ),
  costs(
    5,
    'Weigh cost when choosing services',
    'met',
    'Every part is billed for what it does, so an idle lake costs little more than its storage. The page also says when a plain database is the cheaper choice.'
  ),
  costs(
    7,
    'Use the best pricing model',
    'met',
    'The nightly job can wait, so it runs at the Flex price, a third below the standard one. Queries are billed by the TB, with nothing reserved.'
  ),
  costs(
    8,
    'Match supply to demand',
    'met',
    'The job and the crawler run once a day and stop. A query that reads more than the limit is stopped too.'
  ),
  sus(
    2,
    'Provision only what you use',
    'met',
    'No machine waits between runs, and the job has the fewest workers a Spark job can have.'
  ),
  sus(
    3,
    'Use resources well',
    'partly',
    'The work is collected and done once a day. The job does not use Graviton workers, which Glue 6.0 offers.'
  ),
  sus(
    4,
    'Store and process less data',
    'partly',
    'Tables are compressed, and a query reads only the columns and days it asks for. Raw files stay after they have been turned into tables.'
  ),
]);

const deploymentSteps = [
  'Choose an account where nobody uses Lake Formation yet. If somebody does, put its administrators in lake_admin_arns, because the file replaces that list.',
  'Save the file as main.tf and fill in its variables. analyst_role_name is a role that your analysts can already sign in with. source_role_arns are the systems that bring the data.',
  'Run terraform apply, signed in as somebody who may create IAM roles and change the settings of Lake Formation.',
  'In the S3 console, turn on Block Public Access for the whole account. The file does it for its two buckets only, because other buckets in the account are yours to check.',
  'Have a source put one day of orders under bronze/orders, in a folder such as dt=2027-01-31. The files are JSON with one order on each line. Aim for 128 MB or more in a file.',
  'Start the crawler, then the job with that day as DAY. You don’t have to wait for the night. Then sign in as an analyst, choose the workgroup lake-analysts, and count the rows of lake_curated.orders for that day.',
  'Still as an analyst, try to read lake_raw.orders. It has to be refused. If it is not, somebody gave that role rights in Lake Formation or on the bucket.',
  'Change the columns and the job to fit your own data. The columns are written down twice, in curated_tables and in the job.',
  'After the first night, set how long to keep the log groups that start with /aws-glue, because Glue makes them without an end date. Then decide who is told when the job fails, and add that alarm.',
];

const costAnalysis = {
  region: 'US East (N. Virginia)',
  checkedOn: '2026-12-28',
  source: AWS_PRICES,
  lines: [
    costLine(
      'Files read in the last 30 days',
      200,
      'GB',
      0.023,
      'S3 Intelligent-Tiering, Frequent Access tier.'
    ),
    costLine(
      'Files nobody read for 30 to 90 days',
      400,
      'GB',
      0.0125,
      'The same storage class, Infrequent Access tier.'
    ),
    costLine(
      'Files nobody read for 90 days',
      400,
      'GB',
      0.004,
      'The same storage class, Archive Instant Access tier.'
    ),
    costLine(
      'Glue job, 30 runs of 15 minutes',
      15,
      'DPU hours',
      0.203,
      'Two workers, which are two DPUs, at the Flex price of Glue 6.0.'
    ),
    costLine(
      'Glue crawler, 30 runs of 10 minutes',
      10,
      'DPU hours',
      0.44,
      'Ten minutes is the least that a run is billed for. Counted with two DPUs.'
    ),
    costLine('Athena queries', 2, 'TB read', 5),
    costLine(
      'AWS KMS key',
      1,
      'key',
      1,
      'It costs $2 after its first yearly change and $3 after its second.'
    ),
  ],
  assumptions: [
    'The lake holds 1,000 GB. Every day brings 5 GB of raw files, which become 1.5 GB of tables.',
    'Your analysts read 2 TB a month in all, mostly from the last 30 days.',
    'The nightly job takes 15 minutes. That is an estimate, so read the real time from your first runs.',
    'Under a dollar in all, so not listed: requests to S3 and KMS, the watching of a few thousand files, the logs, and the small second bucket.',
    'Lake Formation permissions and the first million objects in the Data Catalog cost nothing.',
    'List prices in US dollars, before tax and before any discount you have.',
  ],
  optimizations: [
    'Name the days you want in every query. A query without them reads every day there is.',
    'Run the crawler once a week, or only when the raw files change. It costs more than the job here, and the job doesn’t need it.',
    'Add a rule that deletes raw files once you are sure you won’t need them again. They are most of the storage.',
    'Lower query_scan_limit_gb when your usual queries read far less than 100 GB.',
  ],
};

export default {
  serviceDetails,
  waf,
  terraformCode,
  terraformChecked: AWS_TERRAFORM_CHECKED,
  deploymentSteps,
  costAnalysis,
};
