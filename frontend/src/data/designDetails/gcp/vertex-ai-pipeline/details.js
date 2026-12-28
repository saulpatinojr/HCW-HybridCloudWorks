/**
 * The deep dive of "Vertex AI Pipeline": its services, its Well-Architected
 * assessment, how to build it and what it costs.
 *
 * Loaded only when somebody opens the design (see ../../index.js). What every
 * field means: docs/content/design-details.md.
 */
import terraformCode from './main.tf?raw';
import {
  GCP_PRICES,
  GCP_TERRAFORM_CHECKED,
  HOURS,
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
const ML_DOCS = `${DOCS}/gemini-enterprise-agent-platform/machine-learning`;
const icon = iconsOf('gcp');

// The `steps` of a service are the numbers of "How it works" it takes part in.
const serviceDetails = [
  {
    id: 'cloud-storage',
    name: 'Cloud Storage',
    icon: icon('cloud-storage'),
    steps: [1, 2],
    summary:
      'One bucket for the raw data and one for what each run leaves behind: reports, numbers and the files of the model.',
    settings: [
      'The pipeline may read the raw data. It can’t change it.',
      'A file that was replaced or deleted can be brought back for 30 days.',
      'Public access is blocked on both buckets.',
      'The output of old runs is kept, because a model in the registry can still need its files. Clean it up when you retire a model.',
    ],
    docs: {
      label: 'A bucket and an account for pipelines',
      url: `${ML_DOCS}/pipelines/configure-project`,
    },
  },
  {
    id: 'bigquery',
    name: 'BigQuery',
    icon: icon('bigquery'),
    steps: [1],
    summary:
      'Holds the features with their history. A feature is one fact that the model looks at, such as the orders of a customer in the last 90 days.',
    settings: [
      'Every row has a customer, a time and the features at that time. Rows are added and never overwritten.',
      'So a training run can ask what was known on a day in the past, and does not learn from facts that came later.',
      'Only the pipeline writes to the table.',
      'A customer is a number here, without a name or an address.',
    ],
    docs: {
      label: 'Prepare the data for a feature store',
      url: `${ML_DOCS}/featurestore/latest/prepare-data-source`,
    },
  },
  {
    id: 'feature-store',
    name: 'Feature store',
    icon: icon('vertex-ai'),
    steps: [1, 4],
    summary:
      'Gives an application the newest features of one customer within a request. They come from the same table that the model was trained on.',
    settings: [
      'It copies the newest row of every customer from BigQuery at 04:00 UTC each night.',
      'The copy is served by Bigtable, with one node at the least and two at the most. A node costs $0.94 an hour, day and night.',
      'The other kind, Optimized online serving, is being retired. Google switches it off on February 17, 2027.',
      'If your application can send the features along itself, leave the online store out. It is about five sixths of the bill.',
    ],
    docs: {
      label: 'Kinds of online serving',
      url: `${ML_DOCS}/featurestore/latest/online-serving-types`,
    },
  },
  {
    id: 'pipelines',
    name: 'Pipelines in Gemini (formerly Vertex AI Pipelines)',
    icon: icon('vertex-ai'),
    steps: [2, 3],
    summary:
      'Runs the steps in order: check the data, work out the features, train, evaluate. Each step is a container that gets a computer only while it works.',
    settings: [
      'The Terraform file prepares the place and the rights. The steps themselves are code that you write.',
      'A run works as an account of its own, and not as the default account of Compute Engine.',
      'The platform keeps a record of every run: what went in, what came out, and which step made it.',
      'The weekly schedule is made in the console or with the Python SDK, after your first run has worked.',
      'Each run costs $0.03, plus the computers it uses.',
    ],
    docs: {
      label: 'Schedule a pipeline run',
      url: `${ML_DOCS}/pipelines/schedule-pipeline-run`,
    },
  },
  {
    id: 'artifact-registry',
    name: 'Artifact Registry',
    icon: icon('devops'),
    steps: [2],
    summary:
      'Keeps the container images of the steps and of the model server, and the compiled pipelines that a run starts from.',
    settings: [
      'Two repositories: one for images, one for pipeline templates.',
      'A tag of an image can’t be moved to another image, so a run from last month can be repeated.',
      'Every new image is scanned for known weaknesses, for $0.26. The result is shown, and nothing is blocked.',
      'Your CI/CD system may upload. The pipeline may only read.',
    ],
    docs: {
      label: 'Pipeline templates',
      url: `${ML_DOCS}/pipelines/create-pipeline-template`,
    },
  },
  {
    id: 'model-registry',
    name: 'Model registry',
    icon: icon('vertex-ai'),
    steps: [3, 4],
    summary:
      'The list of models and their versions. Your pipeline adds a version only when its evaluation is good enough.',
    settings: [
      'The limit that counts as good enough is a line in your pipeline, and not a setting of the registry.',
      'Exactly one version carries the name default. Let the person who approves move that name, and let your deployment ask for it.',
      'The registry has no approval button. Who may deploy is decided by the rights in the file.',
      'It costs nothing, and there is nothing to build for it.',
    ],
    docs: {
      label: 'Names for model versions',
      url: `${ML_DOCS}/model-registry/model-alias`,
    },
  },
  {
    id: 'online-inference',
    name: 'Online inference',
    icon: icon('vertex-ai'),
    steps: [4],
    summary:
      'The endpoint that your applications ask for a prediction. It keeps the same address when the model behind it changes.',
    settings: [
      'The file builds the endpoint. A person deploys the approved model to it.',
      'Two servers with 2 vCPUs and 8 GB at the least, because Google recommends two or more. Set the most yourself.',
      'More servers start when the processors are more than 60% busy, which is Google’s own setting.',
      'An application may ask for predictions and read features. It can’t deploy or delete a model.',
      'You can send a small part of the traffic to a new model first, and the rest to the old one.',
    ],
    docs: {
      label: 'How an endpoint scales',
      url: `${ML_DOCS}/predictions/autoscaling`,
    },
  },
  {
    id: 'model-monitoring',
    name: 'Model monitoring',
    icon: icon('vertex-ai'),
    steps: [4],
    summary:
      'Compares what applications send with what the model was trained on, and emails you when the two have moved apart.',
    settings: [
      'Once a day it looks at the requests of the last 24 hours.',
      'It warns when a feature is further away than 0.3 from the training data, on a scale that Google explains on its page.',
      'It watches the inputs. It does not know if a prediction turned out to be right.',
      'It works for models on tables of numbers and categories. Images and text need something else.',
      'You create this job after the model is on the endpoint. This is version 1, which is generally available. Version 2 is still a preview.',
    ],
    docs: {
      label: 'Introduction to model monitoring',
      url: `${ML_DOCS}/model-monitoring/overview`,
    },
  },
];

const waf = gcpAssessment('2026-12-28', [
  gOperations(
    1,
    'partly',
    'The endpoint scales by itself and its inputs are watched. No target says how fast or how often it has to answer, no load test is described, and a run that fails tells nobody.'
  ),
  gOperations(
    3,
    'partly',
    'Everything carries a label, a budget sends an email, and the endpoint and the store grow and shrink. The sizes are a first guess, and nobody is asked to review them.'
  ),
  gOperations(
    4,
    'partly',
    'A change in the code starts a run, templates and images have versions, and a model is tested before it is listed. The Terraform file itself is applied by hand.'
  ),
  gSecurity(
    1,
    'partly',
    'Google runs the platform and encrypts everything, and there is no server to patch. The endpoint answers on a public address, and the images of your steps are yours to keep up to date.'
  ),
  gSecurity(
    2,
    'partly',
    'The pipeline, the build system, the approvers and the applications each have an identity of their own. The role that Google asks for in a pipeline can also deploy a model, and there is no VPC Service Controls perimeter.'
  ),
  gSecurity(
    3,
    'partly',
    'Every image is scanned when it is uploaded. An image with a known weakness still runs, and nobody checks who built it.'
  ),
  gSecurity(
    4,
    'open',
    'No one watches the logs of the platform for a strange run, a new model or a flood of requests.'
  ),
  gSecurity(
    5,
    'partly',
    'Code, images, data and models can be traced to a run, and live inputs are watched. The design does not test if the model is fair to all groups of people, and it does not explain a single prediction.'
  ),
  gSecurity(
    7,
    'open',
    'The data stays in one region. Nothing says which raw data is about people, how long it may be kept, or what happens to a model when a person asks to be forgotten.'
  ),
  gReliability(
    2,
    'open',
    'How long the applications can do without predictions is not written down.'
  ),
  gReliability(
    3,
    'partly',
    'Two servers answer, so one can fail. The online store has a single node on a quiet day, everything is in one region, and no failure has been tried.'
  ),
  gReliability(
    4,
    'met',
    'The model servers keep nothing between requests, so more can start at any time. The store adds nodes, and each step of a run gets its own computer.'
  ),
  gReliability(
    5,
    'partly',
    'Drift sends an email. Slow answers, errors and failed runs are measured, and nobody is told.'
  ),
  gReliability(
    6,
    'partly',
    'When a run fails, the old model keeps answering. When the endpoint or the store does not answer, the application has to have an answer of its own, and this design does not give it one.'
  ),
  gReliability(
    8,
    'partly',
    'Files come back for 30 days, tables for seven, and old models stay in the registry. No restore has been tried, and there is no copy in another region.'
  ),
  gCost(
    1,
    'partly',
    'Managed services do the work, and training is paid by the hour it takes. What a prediction is worth, or costs, is not worked out.'
  ),
  gCost(
    2,
    'partly',
    'Every line of the cost is on this page, with what drives it, and labels and a budget are set. No report goes to the team that owns the model.'
  ),
  gCost(
    3,
    'partly',
    'Computers for training exist only during a run. The online store and two model servers are paid day and night, also when nobody asks.'
  ),
  gCost(
    4,
    'open',
    'Nobody is asked to compare the size of the model servers and the store with what they are used for.'
  ),
  gPerformance(
    1,
    'open',
    'No target says how fast a prediction has to be, and the sizes have not been measured with your model. The quota for model servers is not checked.'
  ),
  gPerformance(
    2,
    'partly',
    'Training takes computers only when it runs, and the endpoint and the store follow the traffic. Both have a ceiling that you have to raise before a busy day.'
  ),
  gPerformance(
    3,
    'met',
    'Features, training, registry and endpoint are separate and meet through a table, a version and an address. You can replace one without the others.'
  ),
  gPerformance(
    4,
    'open',
    'There is no goal for the time of an answer, no alert for a slow one, and no dashboard.'
  ),
  gSustainability(
    1,
    'partly',
    'Google counts Iowa as a low-carbon region, with 88% carbon-free energy. No policy keeps other regions out, and runs do not wait for hours with cleaner energy.'
  ),
  gSustainability(
    2,
    'partly',
    'A small model on ordinary processors does this job, and drift tells you when to train. The weekly run trains anyway, even when nothing has changed.'
  ),
  gSustainability(
    3,
    'partly',
    'Steps of a run share no computer that waits for them. The store and two servers stay on through the night.'
  ),
  gSustainability(
    5,
    'partly',
    'There is one table of features for training and serving, in the region where it is used. The output of old runs and the history of the features are never deleted.'
  ),
]);

const deploymentSteps = [
  'Make a project for tests and one for production, and do these steps in the first one before the second. Turn on two APIs by hand, because Terraform needs them before it can start: gcloud services enable cloudresourcemanager.googleapis.com serviceusage.googleapis.com.',
  'Save the file as main.tf and fill in its variables. The online store costs about $690 a month from the first hour, so take its two resources out if you don’t need it yet.',
  'Run terraform plan, read it, and then run terraform apply.',
  'Write the pipeline with the Kubeflow Pipelines SDK. It needs five steps: check the data, add rows to the feature table, train, evaluate, and register the model only when the evaluation passes. Terraform can’t do this for you.',
  'Let your CI/CD system build the images, compile the pipeline, upload both to the two addresses in the output, and start a run. Every run has to name the pipeline account, or Google uses a stronger one.',
  'Look at the first run in the console. Follow the model in the registry back to the data it came from.',
  'Have somebody from the approvers read the evaluation and move the name default to the new version. Then deploy it to the endpoint, on e2-standard-2 with two servers at the least.',
  'Turn on model monitoring for the endpoint. Give it the training data, the notification channel from the output, and a day as the window.',
  'Send a request as an application. Then try to delete the endpoint with the same identity. It has to be refused.',
  'Make two schedules: a short run every night that adds new features before 04:00 UTC, and a full run every week. When an email about drift comes, find out why before you start a run by hand.',
  'Before you delete all this, take the model off the endpoint. Terraform can’t remove an endpoint that still has one.',
];

const costAnalysis = {
  region: 'Iowa (us-central1)',
  checkedOn: '2026-12-28',
  source: GCP_PRICES,
  lines: [
    costLine(
      'Online store, one node',
      HOURS,
      'node hours',
      0.94,
      'Bigtable online serving. It runs day and night.'
    ),
    costLine('Features in the online store', 5, 'GiB', 0.25),
    costLine(
      'Copying features to the online store',
      60,
      'node hours',
      0.08,
      'About 200 MiB of new values each night.'
    ),
    costLine(
      'Model servers',
      2 * HOURS,
      'hours',
      0.0770564,
      'Two e2-standard-2 on the endpoint, day and night.'
    ),
    costLine('Pipeline runs', 34, 'runs', 0.03, 'One short run each night, and four full ones.'),
    costLine(
      'Computers for the runs',
      18,
      'hours',
      0.154126276,
      'e2-standard-4: 12 minutes each night, and three hours for a full run.'
    ),
    costLine(
      'Model monitoring',
      2,
      'GB looked at',
      3.5,
      'One GB of training data for the new model, and one GB of requests.'
    ),
    costLine('Raw data and output of the runs', 100, 'GiB', 0.02, 'Cloud Storage, Standard class.'),
    costLine('Table with the features', 50, 'GiB', 0.023, 'BigQuery active storage.'),
    costLine('Queries on the features', 0.5, 'TiB read', 6.25),
    costLine('Images', 10, 'GiB', 0.1, 'Artifact Registry.'),
    costLine('Scans of new images', 4, 'scans', 0.26),
  ],
  assumptions: [
    'The production project only. A test project with an online store and a model on its endpoint costs about as much.',
    'A small model on a table of customers, trained once a week in three hours on one computer without a GPU.',
    'So few requests that two model servers and one node of the store are enough all month.',
    'Google gives small amounts of BigQuery and Artifact Registry for free each month. Nothing is taken off for that here.',
    'Not listed: the disks of the computers in a run, the logs, and the requests to the buckets. They come to a few dollars at most.',
    'List prices in US dollars, before tax and before any discount you have.',
  ],
  optimizations: [
    'Leave the online store out when your application knows the features itself. That saves about $690 a month.',
    'Use batch inference when a prediction can wait until the next morning. Then nothing has to run between the jobs.',
    'Take the model off the endpoint of the test project when nobody tests. An endpoint without a model costs nothing.',
    'Train when the inputs have moved, and not every week, once you know how fast they move.',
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
