/**
 * The deep dive of "Zero Trust Security": its services, its Well-Architected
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
const icon = iconsOf('gcp');

// The `steps` of a service are the numbers of "How it works" it takes part in.
const serviceDetails = [
  {
    id: 'cloud-identity',
    name: 'Cloud Identity',
    icon: icon('security-identity'),
    steps: [1],
    summary:
      'Knows who your people are. Everybody signs in here, employees and contractors alike, and one group says who may open the applications.',
    settings: [
      'You set it up, not the Terraform file. The free edition has 2-Step Verification and security keys.',
      'Ask for 2-Step Verification from everybody in the group.',
      'Contractors need an account in your organization. The sign-in this design uses lets nobody else in.',
      'Take a person out of the group, and the next request is refused in both applications.',
    ],
    docs: {
      label: 'Cloud Identity editions',
      url: `${DOCS}/identity/docs/editions`,
    },
  },
  {
    id: 'chrome-enterprise-premium',
    name: 'Chrome Enterprise Premium',
    icon: icon('security-identity'),
    steps: [1, 2],
    summary:
      'Reports the state of the laptop, so that a rule can ask for more than a password. It was called BeyondCorp Enterprise before.',
    settings: [
      'You buy a license for each person. Rules that look at a device need it.',
      'The Endpoint Verification extension in Chrome sends what it knows about the laptop.',
      'The rule here asks for an encrypted disk, a screen lock, a recent operating system, and an administrator who approved the laptop.',
      'It also asks for a country you work in. That is the United States until you change it.',
      'You choose the oldest version of each operating system. One you don’t name is refused.',
    ],
    docs: {
      label: 'Endpoint Verification',
      url: `${DOCS}/endpoint-verification/docs/overview`,
    },
  },
  {
    id: 'identity-aware-proxy',
    name: 'Identity-Aware Proxy',
    icon: icon('security-identity'),
    steps: [2],
    summary:
      'The only door. It is part of the load balancer in front of both applications, and it checks the person and the device on every request.',
    settings: [
      'A global external Application Load Balancer listens on 443 only, with TLS 1.2 or newer. Google makes and renews its certificate.',
      'Being in the group is not enough: the right to come in holds only while the device meets the rule.',
      'It signs a header on each request it lets through. Your application has to check that header, or somebody inside the network could pretend.',
      'Every decision is written to the audit logs, with the person, the address and the answer.',
      'From the load balancer to your application the request travels over HTTP inside Google’s network. Use HTTPS there when you have to prove that it is encrypted.',
    ],
    docs: {
      label: 'What Identity-Aware Proxy does, and what it doesn’t',
      url: `${DOCS}/iap/docs/concepts-overview`,
    },
  },
  {
    id: 'compute-engine',
    name: 'Compute Engine',
    icon: icon('compute-engine'),
    steps: [4],
    summary:
      'Runs the internal application on two servers that nobody can reach directly. A server that stops answering is replaced.',
    settings: [
      'Two e2-standard-2 servers in two zones, with secure boot, on Debian 13.',
      'No public address and no way out to the internet. They reach Google’s APIs only.',
      'The firewall lets in Google’s load balancers on port 8080, and nobody else. No rule lets SSH in.',
      'Because they can’t reach Debian’s servers, they don’t update themselves. Apply the file every month, and new servers with the newest image take their place.',
      'A placeholder page runs until you put your application there.',
    ],
    docs: {
      label: 'Check the signed header',
      url: `${DOCS}/iap/docs/signed-headers-howto`,
    },
  },
  {
    id: 'gke',
    name: 'Google Kubernetes Engine (GKE)',
    icon: icon('gke'),
    steps: [4],
    summary:
      'Runs the internal services in an Autopilot cluster, where Google looks after the nodes. They stand behind the same proxy as the servers.',
    settings: [
      'The nodes have private addresses only. Google sizes, hardens and updates them.',
      'The control plane has no IP address to connect to. You reach it by a DNS name, and Google checks who you are first.',
      'The cluster starts empty. You deploy your services, then tell the file in which zones they run, and it connects them to the load balancer.',
      'Only one Kubernetes service account may read the data, so another pod in the cluster can’t.',
    ],
    docs: {
      label: 'Network isolation in GKE',
      url: `${DOCS}/kubernetes-engine/docs/concepts/network-isolation`,
    },
  },
  {
    id: 'vpc-service-controls',
    name: 'VPC Service Controls',
    icon: icon('security-identity'),
    steps: [3],
    summary:
      'A line around the project’s data. Once it is switched on, a stolen password alone is not enough to read the data from outside.',
    settings: [
      'It guards the APIs of BigQuery and Cloud Storage in this project.',
      'It starts in dry-run mode: it logs what it would refuse and refuses nothing. You switch it on once the log is clean.',
      'The people and the service accounts you name can still manage the data from outside.',
      'The network sends its calls to Google through restricted.googleapis.com, which refuses every API a perimeter can’t guard.',
      'It guards data, not the names of buckets and tables. IAM has to do that part.',
    ],
    docs: {
      label: 'VPC Service Controls',
      url: `${DOCS}/vpc-service-controls/docs/overview`,
    },
  },
  {
    id: 'bigquery',
    name: 'BigQuery',
    icon: icon('bigquery'),
    steps: [3],
    summary:
      'Holds the tables the applications read. It sits inside the perimeter, and the applications read it with identities of their own.',
    settings: [
      'One dataset in Iowa, the same region as the applications.',
      'Both applications may read tables and run queries. Neither may change or delete one.',
      'You can go back to any moment in the last seven days.',
    ],
    docs: {
      label: 'Go back in time in BigQuery',
      url: `${DOCS}/bigquery/docs/time-travel`,
    },
  },
  {
    id: 'cloud-storage',
    name: 'Cloud Storage',
    icon: icon('cloud-storage'),
    steps: [3],
    summary:
      'Holds the files the applications read, inside the same perimeter. It can’t be opened to the public, not even by mistake.',
    settings: [
      'Public access is blocked on the bucket, and rights are given on the bucket as a whole.',
      'Both applications may read files, and may not change them.',
      'An older version of a file is kept for 30 days, and a deleted one can be brought back for seven more.',
    ],
    docs: {
      label: 'Public access prevention',
      url: `${DOCS}/storage/docs/public-access-prevention`,
    },
  },
  {
    id: 'security-command-center',
    name: 'Security Command Center',
    icon: icon('security-command-center'),
    steps: [4],
    summary:
      'Looks for weak settings and signs of an attack in the project. A serious finding sends an email to the people on call.',
    settings: [
      'Premium, paid by use and for this project only. You switch it on in the console, which the Terraform file can’t do.',
      'It looks at settings, at the memory of servers, at containers and at the logs.',
      'A new finding of high or critical severity goes to a Pub/Sub queue. As long as one waits there, Cloud Monitoring has an open alert.',
      'The free Standard tier has no threat detection, which is why this design pays for Premium.',
    ],
    docs: {
      label: 'Switch it on for one project',
      url: `${DOCS}/security-command-center/docs/activate-scc-for-a-project`,
    },
  },
];

const waf = gcpAssessment('2026-12-28', [
  gOperations(
    1,
    'partly',
    'Requests, health checks and network flows are logged. There is no target for how well the applications should answer, and no load test.'
  ),
  gOperations(
    2,
    'partly',
    'A serious finding emails the people on call. There is no runbook, and nothing is repaired by itself but a server that stops.'
  ),
  gOperations(
    3,
    'partly',
    'Autopilot sizes the nodes for the pods, and a budget and a label are in place. The two servers stay two, busy or not.'
  ),
  gOperations(
    4,
    'partly',
    'Everything in the project is in one file, and new images roll out by themselves on an apply. No pipeline tests a change before it reaches your people.'
  ),
  gSecurity(
    1,
    'partly',
    'There are several layers, no public addresses, secure boot and nodes that Google hardens. The step from the load balancer to the application is HTTP, and the servers get updates only when you apply.'
  ),
  gSecurity(
    2,
    'partly',
    'Every request is checked for the person and the device, and logged. Administrators keep their rights all the time, and nothing looks inside the traffic for an intruder.'
  ),
  gSecurity(
    3,
    'partly',
    'The perimeter, narrow roles and blocked public access stop mistakes before they happen. Nothing scans your code or your images before they run.'
  ),
  gSecurity(
    4,
    'partly',
    'Security Command Center looks for threats and weak settings all day. Nobody hunts for more or practices an attack.'
  ),
  gSecurity(
    7,
    'partly',
    'The data is in one region, behind a perimeter, and access is logged. It is not classified, and no organization policy keeps it in that region.'
  ),
  gReliability(
    2,
    'open',
    'No target is set for the applications, so nobody can say whether two servers in one region are enough.'
  ),
  gReliability(
    3,
    'partly',
    'Two servers in two zones, a cluster across zones, and health checks that move traffic away. There is one region, and nobody has tried losing a zone.'
  ),
  gReliability(
    4,
    'partly',
    'The load balancer, the cluster and BigQuery grow by themselves. The servers don’t, and a pod in a new zone has to be added to the file by hand.'
  ),
  gReliability(
    5,
    'partly',
    'Logs are on everywhere, and there is one alert, on findings. Nothing tells you that an application is down or slow.'
  ),
  gReliability(
    6,
    'open',
    'Nothing limits how many requests a person can send, and nothing is dropped early when there are too many.'
  ),
  gReliability(
    7,
    'open',
    'No failure is rehearsed, neither a lost zone nor a rule that locks everybody out.'
  ),
  gReliability(
    8,
    'partly',
    'Tables can go back seven days, and files keep their older versions for 30. No restore is tried, and no copy exists in another region.'
  ),
  gCost(
    1,
    'partly',
    'Google runs the door, the cluster and the data, and the page says what each person costs. What the VPN you replace costs is for you to compare.'
  ),
  gCost(
    2,
    'partly',
    'Every line of the cost is on this page, with its price. There is one label and one budget, and no report for each team.'
  ),
  gCost(
    3,
    'partly',
    'Both applications share one load balancer, and pods are billed for what they ask for. A test copy would cost as much as this one.'
  ),
  gCost(4, 'open', 'Nobody looks for a license that isn’t used or a server that is too large.'),
  gPerformance(
    1,
    'open',
    'The sizes are a guess for 50 people. No quota is watched, and no alert says when they are too small.'
  ),
  gPerformance(
    2,
    'partly',
    'The cluster can add nodes and BigQuery needs no size. The number of pods and servers is fixed until you add a rule that changes it.'
  ),
  gPerformance(
    3,
    'met',
    'The check at the door, the two applications and the data are separate parts. Each can be changed or replaced without the others.'
  ),
  gPerformance(
    4,
    'open',
    'The load balancer measures how long each request takes, and nobody has said how long is too long.'
  ),
  gSustainability(
    1,
    'partly',
    'Everything runs in us-central1, which Google marks as a low-carbon region. No organization policy keeps what comes later in such a region.'
  ),
  gSustainability(
    3,
    'partly',
    'Autopilot packs the pods onto as few nodes as they need. The two servers run at night, when nobody works.'
  ),
  gSustainability(
    5,
    'partly',
    'Older versions of files go after 30 days, and there is one copy in one region. Nothing moves files that are rarely read to a colder class.'
  ),
]);

const deploymentSteps = [
  'Start with the people. In Cloud Identity or Google Workspace, give every employee and contractor an account, ask for 2-Step Verification, and put those who may come in into one group.',
  'Buy Chrome Enterprise Premium for the people in that group, roll out Chrome with the Endpoint Verification extension, and approve their laptops in the Admin console.',
  'Find the number of your organization’s access policy, or create one for the whole organization. You need the Access Context Manager Admin role for it.',
  'Switch on Security Command Center Premium for the project in the console, and turn on the Cloud Resource Manager API.',
  'Save the file as main.tf and fill in its variables. Leave gke_service_zones empty and enforce_perimeter false, name yourself in perimeter_admins, then run terraform apply.',
  'Point both names to the address in the output. Google makes the certificate after that, which can take a while. Then open the first name from an approved laptop, and once more from one that isn’t approved. The second one has to be refused.',
  'Deploy your services to the cluster, on port 8080 and with a page at /healthz. Use the namespace, the service account and the annotation from the outputs. Put the zones where they run into gke_service_zones and apply again.',
  'Put your own application on the servers, and have both applications check the signed header against the audiences in the output.',
  'Watch the audit logs for what the perimeter would refuse, for at least one full month of work. Fix those entries, then set enforce_perimeter to true and apply.',
  'Switch off the VPN for these two applications once everybody comes in this way, and keep a written way back in for an administrator who is locked out.',
];

const costAnalysis = {
  region: 'Iowa (us-central1)',
  checkedOn: '2026-12-28',
  source: GCP_PRICES,
  lines: [
    costLine(
      'Chrome Enterprise Premium, 50 people',
      50,
      'people',
      6,
      'The number of people is an example. Yours changes this line and little else.'
    ),
    costLine('Load balancer, always on', HOURS, 'hours', 0.025),
    costLine('Data through the load balancer, both ways', 110, 'GiB', 0.008),
    costLine('Data sent to your people in North America', 100, 'GiB', 0.12),
    costLine('Servers, 2 e2-standard-2', 2 * HOURS, 'server hours', 0.06701142),
    costLine('Server disks, 2 balanced of 20 GiB', 40, 'GiB', 0.1),
    costLine(
      'GKE cluster fee',
      HOURS,
      'hours',
      0.1,
      'Google gives each billing account $74.40 a month of credit for one Autopilot cluster. It is not taken off here.'
    ),
    costLine(
      'GKE pods, processor',
      HOURS,
      'vCPU hours',
      0.0445,
      'Two pods that ask for half a vCPU and 2 GiB each.'
    ),
    costLine('GKE pods, memory', 4 * HOURS, 'GiB hours', 0.0049225),
    costLine('BigQuery storage', 100, 'GiB', 0.023),
    costLine('BigQuery queries', 1, 'TiB', 6.25),
    costLine('Cloud Storage, Standard', 100, 'GiB', 0.02),
    costLine(
      'Security Command Center Premium, servers and pods',
      5 * HOURS,
      'vCPU hours',
      0.0071,
      'Four vCPUs in the servers and one in the pods.'
    ),
    costLine('Security Command Center Premium, queries', 1, 'TiB', 1),
    costLine('Load balancer, audit and application logs', 5, 'GiB', 0.5),
    costLine('Flow and firewall logs', 2, 'GiB', 0.5),
  ],
  assumptions: [
    '50 people who open two small internal applications on working days, and 100 GiB of data in each store.',
    'Free amounts are not taken off: the first TiB of queries, 10 GiB in BigQuery, 50 GiB of logs and the GKE credit would save about $80.',
    'Under a dollar each, so not listed: three private DNS zones, the pods’ disks, Pub/Sub, and requests to Cloud Storage.',
    'Identity-Aware Proxy, access levels by address, and the certificate have no price of their own. Cloud Identity is counted as its free edition.',
    'The licenses may be billed apart from the project. Lower the budget in the file by that part if so.',
    'List prices in US dollars, before tax and before any discount you have.',
  ],
  optimizations: [
    'License the people who open these applications, not the whole company, and look at the list every quarter.',
    'Move the application on the servers into the cluster as well. The two servers and their disks are about $100 a month.',
    'Commit to the servers for one or three years once their size has settled.',
    'Without rules about the device you don’t need the licenses. You then trust any laptop that a person signs in from.',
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
