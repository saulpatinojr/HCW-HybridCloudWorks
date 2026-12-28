/**
 * The deep dive of "Cloud Run Microservices": its services, its
 * Well-Architected assessment, how to build it and what it costs.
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
const icon = iconsOf('gcp');

// The `steps` of a service are the numbers of "How it works" it takes part in.
const serviceDetails = [
  {
    id: 'public-service',
    name: 'Public Cloud Run service',
    icon: icon('cloud-run'),
    steps: [1, 2],
    summary:
      'Takes the requests of your users and answers them at once. What takes longer it hands on as a message.',
    settings: [
      'No instance runs without requests, and at most 20 run at a time. An instance has 1 vCPU and 512 MiB.',
      'The first request after a quiet time waits for an instance to start. Set api_min_instances to 1 when that hurts, for about $10 a month.',
      'Its service account may do one thing: publish to one topic.',
      'Anybody on the internet can call it, so your code has to check who is calling.',
      'A request may take 30 seconds. After that the caller gets an error.',
    ],
    docs: {
      label: 'About instance autoscaling',
      url: `${DOCS}/run/docs/about-instance-autoscaling`,
    },
  },
  {
    id: 'pub-sub',
    name: 'Pub/Sub',
    icon: icon('data-analytics'),
    steps: [2, 3],
    summary:
      'Holds the messages until they are dealt with, so the two services do not have to be up at the same time. A second topic takes the messages that keep failing.',
    settings: [
      'A message can arrive twice and in another order. Your code has to allow for both.',
      'A failed message is tried again, after 10 seconds at first and up to 10 minutes later on.',
      'After about ten tries it goes to the dead-letter topic. You switch this on with one command, because Terraform cannot set it on the subscription that Eventarc makes.',
      'Failed messages stay there for seven days, and an email tells you about the first one.',
      'Messages are stored in your region only.',
    ],
    docs: {
      label: 'Handle message failures',
      url: `${DOCS}/pubsub/docs/handling-failures`,
    },
  },
  {
    id: 'eventarc',
    name: 'Eventarc',
    icon: icon('integration-services'),
    steps: [3, 4],
    summary:
      'Turns each message into an event in the CloudEvents format and sends it to the internal service as an HTTP request.',
    settings: [
      'One trigger, for messages on one topic. It has to be in a single region.',
      'It signs every call with a service account of its own. That account may call the internal service and nothing else.',
      'It keeps an event for 24 hours while the internal service fails. Without the dead-letter topic the event is lost after that.',
      'A new trigger can take up to two minutes before it works.',
      'Eventarc is free for messages from Pub/Sub. You pay for Pub/Sub.',
    ],
    docs: {
      label: 'Route Pub/Sub events to Cloud Run',
      url: `${DOCS}/eventarc/standard/docs/run/route-trigger-cloud-pubsub`,
    },
  },
  {
    id: 'internal-service',
    name: 'Internal Cloud Run service',
    icon: icon('cloud-run'),
    steps: [4],
    summary:
      'Does the slow work and writes the result to the database. It starts when an event arrives and goes away when there is nothing left to do.',
    settings: [
      'It accepts traffic from inside Google Cloud only, and only calls that Eventarc has signed.',
      'At most ten instances with ten events each. This also protects the database, which takes 100 connections.',
      'An event may take 60 seconds. When the service answers with an error or not at all, the event comes back later.',
      'Its service account may read one secret, the password of the database.',
    ],
    docs: {
      label: 'Restrict network ingress for Cloud Run',
      url: `${DOCS}/run/docs/securing/ingress`,
    },
  },
  {
    id: 'direct-vpc-egress',
    name: 'VPC network with Direct VPC egress',
    icon: icon('networking'),
    steps: [4],
    summary:
      'Gives the internal service a way into the private network, with no connector in between that runs and costs money all the time.',
    settings: [
      'One subnet with 256 addresses. Cloud Run wants 64 or more, because it takes them in blocks.',
      'Only calls to private addresses take this way. Calls to Google’s own services do not.',
      'One firewall rule: PostgreSQL, from this subnet to the database server. Nothing else gets in.',
      'The first connection of a new instance can take a minute or more, says Google. Let your code wait and try again.',
      'Network flows are logged for half of the traffic.',
    ],
    docs: {
      label: 'Direct VPC with a VPC network',
      url: `${DOCS}/run/docs/configuring/vpc-direct-vpc`,
    },
  },
  {
    id: 'database',
    name: 'Database on Compute Engine',
    icon: icon('compute-engine'),
    steps: [4],
    summary:
      'PostgreSQL 18 in a container on one small server, with a disk of its own for the data. You look after it yourself.',
    settings: [
      'An e2-small server with a private address. It cannot be reached from the internet, and cannot reach it.',
      'The password is in Secret Manager. You put it there yourself, so it is not in the state of Terraform.',
      'A snapshot every night at 04:00 UTC, kept for 14 days in the same region. Up to a day of work can be lost.',
      'It is one server in one zone. When that zone is down, events wait and are tried again.',
      'Nothing updates the system or PostgreSQL. Cloud SQL is the service to look at when you want Google to do that.',
    ],
    docs: {
      label: 'Containers on Container-Optimized OS',
      url: `${DOCS}/container-optimized-os/docs/how-to/run-container-instance`,
    },
  },
  {
    id: 'cloud-trace',
    name: 'Cloud Trace',
    icon: icon('observability'),
    steps: [1],
    summary:
      'Shows how long a request took. Cloud Run sends a sample of its requests there, with nothing to set up.',
    settings: [
      'At most one request every ten seconds for each instance. You cannot change that rate.',
      'These traces are free. Spans that your own code adds are not.',
      'What happens inside a request shows up only when your code adds it.',
      'The trace of a request does not lead on to the slow work, unless your code passes the trace on in the message.',
    ],
    docs: {
      label: 'Distributed tracing for Cloud Run',
      url: `${DOCS}/run/docs/trace`,
    },
  },
];

const waf = gcpAssessment('2026-12-28', [
  gOperations(
    1,
    'partly',
    'There are logs, traces of a sample of the requests, and an alert for messages that keep failing. No target is set, and nothing is tested under load.'
  ),
  gOperations(
    3,
    'partly',
    'The services shrink to nothing when it is quiet, everything has labels, and a budget sends emails. The database server is a guessed size.'
  ),
  gOperations(
    4,
    'partly',
    'All of it is Terraform, except two commands you run by hand. A new version gets every request at once, and the pipeline is yours to add.'
  ),
  gSecurity(
    1,
    'partly',
    'Every part has a service account with few rights, and the database is in a private network. The connection to PostgreSQL has no TLS of its own, and the keys for stored data are Google’s.'
  ),
  gSecurity(
    2,
    'partly',
    'Calls between the services are signed and no key is stored. The public service takes calls from anybody, with no Cloud Armor in front, and the internal one signs in as the owner of the database.'
  ),
  gSecurity(
    3,
    'open',
    'A container runs as soon as you name it. Nothing scans it, checks who built it, or stops one that nobody approved.'
  ),
  gSecurity(
    4,
    'open',
    'The logs an investigation needs are there. Nothing reads them, looks for patterns in them or tells somebody.'
  ),
  gSecurity(
    7,
    'partly',
    'Messages, orders, the password and the snapshots stay in the region you choose. Nothing finds out which of your data is personal.'
  ),
  gReliability(
    1,
    'partly',
    'Cloud Run measures the errors and the time of every request to the public service. A trace ends there, so the slow work is not followed.'
  ),
  gReliability(
    2,
    'open',
    'No target says how often it may fail, how soon an order must be done, or how much data may be lost.'
  ),
  gReliability(
    3,
    'partly',
    'Cloud Run runs in several zones of the region. The database is one server in one zone, and nothing takes over from it.'
  ),
  gReliability(
    4,
    'partly',
    'Both services add and remove instances by themselves and keep no data. The database cannot grow without a stop.'
  ),
  gReliability(
    5,
    'partly',
    'You hear about messages that keep failing. Nobody hears when the public service gives errors or the database is down.'
  ),
  gReliability(
    6,
    'partly',
    'When the internal service or the database is down, users still get their answer and the work waits. Nothing limits how much one caller can send.'
  ),
  gReliability(
    7,
    'open',
    'The steps on this page describe two drills. Nothing repeats them, and there is no recovery time to compare them with.'
  ),
  gReliability(
    8,
    'partly',
    'There is a snapshot for each of the last 14 nights. They are in the same region as the server, nobody is told when one fails, and no restore has been tried.'
  ),
  gCost(
    1,
    'partly',
    'Cloud Run, Pub/Sub and Eventarc are run by Google and paid by use. Google advises Cloud SQL over a database on a server of your own.'
  ),
  gCost(
    3,
    'partly',
    'Work that comes and goes runs on services that come and go with it, up to a limit. The database server runs day and night at a size nobody has measured.'
  ),
  gCost(
    4,
    'partly',
    'CPU, memory and requests are measured, and traces are a sample. Nobody is asked to look at the numbers and change something.'
  ),
  gPerformance(
    1,
    'partly',
    'Limits on both services keep the bill and the database safe. They were not found by a load test, and quotas are not checked.'
  ),
  gPerformance(
    2,
    'partly',
    'Cloud Run, Pub/Sub and Eventarc follow the demand without a rule to tune. The database does not.'
  ),
  gPerformance(
    3,
    'met',
    'The services meet only through a message, so each can fail, change and scale without the other. Neither keeps anything between requests.'
  ),
  gPerformance(
    4,
    'open',
    'There is no target for speed and no alert when it drops. The traces and the numbers are there to start with.'
  ),
  gSustainability(
    1,
    'met',
    'Google marks the default region as low in carbon: Iowa ran on 88% carbon-free energy, on the day this was checked. Look again if you change it.'
  ),
  gSustainability(
    3,
    'partly',
    'The services use nothing while nobody needs them. The database server runs all the time.'
  ),
  gSustainability(
    5,
    'partly',
    'Failed messages go after seven days, snapshots after 14 and logs after 30. Orders are kept forever, because only you know how long you need them.'
  ),
]);

const deploymentSteps = [
  'Put your two services into containers that listen on port 8080. The public one publishes to the topic in ORDERS_TOPIC. The internal one takes events by POST and answers with 200 only when the work is done. For a first try, the sample from Google stands in for both.',
  'Make the internal service safe to call twice with the same event, and let it wait and try again when the database does not answer yet.',
  'Save the file as main.tf and fill in its variables. In a new project, enable the Service Usage API and the Cloud Resource Manager API before you start.',
  'Run terraform apply. If the trigger fails in a new project, wait a few minutes and apply again: Google may still be making the accounts it needs.',
  'Run the command in the output set_password_command. The database server looks for the password every half minute and then starts PostgreSQL.',
  'Run the command in the output dead_letter_command. Until then, an event that fails for 24 hours is lost. Run it again if the trigger is ever replaced.',
  'Give the internal service a database user of its own that may only do what it needs. The one you start with owns everything.',
  'Send an order and check that it ends up in the database. Then open the run.app address of the internal service in a browser and check that you are turned away.',
  'Practice a failure: make the internal service answer with an error, send one order, and wait for the email. Repair it, then publish the message again from the dead-letter subscription.',
  'Practice a loss: make a new disk from a snapshot, start a second database server with it, and write down how long that took. The first server is protected against deletion, so change that before terraform destroy.',
];

const costAnalysis = {
  region: 'Iowa (us-central1)',
  checkedOn: '2026-12-28',
  source: GCP_PRICES,
  lines: [
    costLine(
      'Cloud Run requests',
      2.5,
      'million',
      0.4,
      'Two million from users, and one event for every fourth of them.'
    ),
    costLine(
      'Cloud Run CPU',
      4.5,
      'blocks of 100,000 vCPU-seconds',
      2.4,
      'A tenth of a second for each request and half a second for each event, one at a time.'
    ),
    costLine('Cloud Run memory', 2.25, 'blocks of 100,000 GiB-seconds', 0.25),
    costLine('Database server, e2-small', HOURS, 'hours', 0.016752855),
    costLine('Its two disks', 30, 'GiB', 0.1, '10 GiB for the system and 20 GiB for the data.'),
    costLine('Snapshots', 10, 'GiB', 0.05, 'Each holds only what changed since the one before.'),
    costLine('Logs', 5, 'GiB', 0.5, 'About 2 KB for each request and event.'),
    costLine('Sent to users', 20, 'GiB', 0.12, 'About 10 KB for each answer.'),
  ],
  assumptions: [
    'Two million requests a month, less than one a second, and 500,000 orders to work on.',
    'With no requests at all, the server, its disks and the snapshots are left, which is about $16 a month.',
    'Requests that overlap share an instance, so a busy hour costs less than this.',
    'Not listed because they come to cents: Pub/Sub, the secret, the network flow logs and traffic between zones. Eventarc and the automatic traces are free.',
    'The email alert is free for now. Google plans to charge for alerts from September 2027.',
    'The free amounts that Google gives each month are not taken off. They would cover the Cloud Run lines for memory and logs, and part of the others.',
    'On-demand prices in US dollars, before tax and before any discount you have.',
  ],
  optimizations: [
    'Let one instance take several requests at a time, which is the default. An instance that waits for a database can serve others meanwhile.',
    'Keep api_min_instances at 0 until somebody complains about the first request. One waiting instance adds about $10 a month.',
    'Write fewer log lines. Logs grow with every request.',
    'Put several small orders into one message when they come together. Pub/Sub counts every message as 1 KB or more.',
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
