/**
 * The deep dive of "Waste Identification & Alerts": its services, how far it
 * brings each capability of the FinOps Framework, how to build it and what it
 * costs to run.
 *
 * What every field means: docs/content/design-details.md.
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
    id: 'cloud-scheduler',
    name: 'Cloud Scheduler',
    icon: icon('developer-tools'),
    steps: [1, 2, 3],
    summary:
      'Starts the scan and the classifier every night and the digest every Monday morning. It never starts the clean-up job.',
    settings: [
      'The scan runs at 2 a.m., the classifier at 4 a.m., and the digest at 8 a.m. on Mondays, in your time zone.',
      'The classifier does not know by itself if the scan was complete. Your code has to check that before it marks anything.',
      'It has an identity of its own, which may start these three jobs and do nothing else.',
    ],
    docs: {
      label: 'Run a job on a schedule',
      url: `${DOCS}/run/docs/execute/jobs-on-schedule`,
    },
  },
  {
    id: 'inventory-scan',
    name: 'Inventory scan (Cloud Run job)',
    icon: icon('cloud-run'),
    steps: [1],
    summary:
      'Lists the disks, addresses and machines in all three clouds once a day, with how busy each one was. It can read and it cannot change anything.',
    settings: [
      'One virtual CPU and 512 MB of memory, for at most one hour.',
      'In Google Cloud it has three viewer roles on the organization. In AWS and Azure it has a read-only role that you make there.',
      'It copies the owner label and the keep label of every resource, or the tags of that name.',
      'The Terraform starts Google’s public sample container. It finds nothing. The code that scans is yours to write and to put in its place.',
      'When it writes an error, you get an email.',
    ],
    docs: {
      label: 'Cloud Run jobs',
      url: `${DOCS}/run/docs/create-jobs`,
    },
  },
  {
    id: 'asset-inventory',
    name: 'Cloud Asset Inventory and Recommender',
    icon: icon('management-tools'),
    steps: [1, 2],
    summary:
      'Google’s own lists. Cloud Asset Inventory knows every resource in the organization, and Recommender has an opinion about some of them.',
    settings: [
      'Cloud Asset Inventory is free to use, and saves the scan from asking each project in turn.',
      'Recommender calls a disk or an address idle after 15 days with nothing attached.',
      'It calls a machine idle after 14 days of little use. It leaves out machines with a GPU or a Local SSD, and those of Google Kubernetes Engine.',
      'It has no advice on idle load balancers. For those you need a check of your own.',
      'This design waits for 30 days and uses the advice as one more reason, not as the decision.',
    ],
    docs: {
      label: 'The list of recommenders',
      url: `${DOCS}/recommender/docs/recommenders`,
    },
  },
  {
    id: 'aws-role',
    name: 'AWS IAM role',
    icon: iconsOf('aws')('iam-role'),
    steps: [1],
    summary:
      'Lets the scan look at your AWS accounts without a stored key. Each account has a role that trusts one Google service account.',
    settings: [
      'The scan shows AWS a token from Google and gets credentials that end by themselves.',
      'AWS knows Google as an identity provider already, so you only make the role.',
      'The role needs five permissions: describe regions, volumes, addresses and instances in Amazon EC2, and read data from Amazon CloudWatch.',
      'It is not in the Terraform file, which works in Google Cloud. The deployment steps say what it has to trust.',
    ],
    docs: {
      label: 'A role for OpenID Connect federation',
      url: 'https://docs.aws.amazon.com/IAM/latest/UserGuide/id_roles_create_for-idp_oidc.html',
    },
  },
  {
    id: 'entra-app',
    name: 'Microsoft Entra app registration',
    icon: iconsOf('azure')('app-registrations'),
    steps: [1],
    summary:
      'Does the same for Azure. One app trusts the Google service account and has the Reader role on your subscriptions.',
    settings: [
      'The app has a federated credential in place of a secret, so nothing expires and nothing can leak.',
      'Give it Reader on a management group, and new subscriptions in it are covered as well.',
      'It is not in the Terraform file either.',
    ],
    docs: {
      label: 'Trust a Google Cloud identity in Microsoft Entra ID',
      url: 'https://learn.microsoft.com/en-us/entra/workload-id/workload-identity-federation-google-cloud',
    },
  },
  {
    id: 'bigquery',
    name: 'BigQuery',
    icon: icon('bigquery'),
    steps: [2, 3, 4],
    summary:
      'Four small tables: what exists and how busy it is, what was marked, what the owner answered, and what the clean-up job did.',
    settings: [
      'The daily inventory is dropped after 35 days, which leaves enough to look back 30.',
      'Findings, answers and clean-ups stay for 400 days, so you can still see who let go of what.',
      'Each part has access to the tables it needs and to no other. The clean-up job can read the answers and cannot write one.',
      'Terraform does not delete a table until you switch its deletion protection off.',
    ],
    docs: {
      label: 'Partition expiration',
      url: `${DOCS}/bigquery/docs/managing-partitioned-tables`,
    },
  },
  {
    id: 'waste-classifier',
    name: 'Waste classifier (Cloud Run job)',
    icon: icon('cloud-run'),
    steps: [2],
    summary:
      'Compares the last 30 days and marks a disk or an address with nothing attached, and a machine that hardly did anything.',
    settings: [
      'It writes down the reason, the first quiet day it knows of, and what the resource costs at list price.',
      'It never marks a resource with the keep label, or one that an owner has kept before.',
      'It reads the tables only. It has no access to any cloud.',
      'What counts as quiet is a number in your code. Start strict, because a wrong finding costs you the trust of the owner.',
      'A standby server looks idle and is not waste. That is why a person decides.',
    ],
    docs: {
      label: 'How Google finds idle machines',
      url: `${DOCS}/compute/docs/instances/idle-vm-recommendations-overview`,
    },
  },
  {
    id: 'weekly-digest',
    name: 'Weekly digest and answer page',
    icon: icon('integration-services'),
    steps: [3],
    summary:
      'A job sends each owner one message a week with a link. The link opens a page with their findings and two choices for each: keep it, or let it go.',
    settings: [
      'The page is a Cloud Run service. Identity-Aware Proxy asks for a sign-in, and lets in one Google group.',
      'The answer is stored with the name of the person who signed in. Your code reads that name from the signed header of the proxy.',
      'No answer means nothing happens. The finding comes back the week after.',
      'Google Cloud has no service that sends mail to anybody you like. The job uses your own mail or chat service, and its key is kept in Secret Manager.',
      'Resources without an owner go to whoever you name for them. Nobody can approve them by accident.',
    ],
    docs: {
      label: 'Identity-Aware Proxy for Cloud Run',
      url: `${DOCS}/run/docs/securing/identity-aware-proxy-cloud-run`,
    },
  },
  {
    id: 'clean-up-job',
    name: 'Clean-up job (Cloud Run job)',
    icon: icon('cloud-run'),
    steps: [4],
    summary:
      'Runs when an owner lets something go. It copies a disk to a snapshot, checks the snapshot, and then deletes the disk. A machine is stopped and not deleted.',
    settings: [
      'At first it has no rights. It gets them in the Google Cloud folders you name, and nowhere in AWS or Azure. There the owner does the last step.',
      'It holds the one role in this design that can delete something, and that role covers disks only.',
      'It does not release an address. An address has no snapshot to go back to, so its owner does that.',
      'The snapshot is an archive snapshot in the FinOps project, so it survives when the project of the disk is deleted. Google bills it for at least 90 days.',
      'The job cannot delete snapshots. The digest lists the ones past their end date, and a person deletes them.',
    ],
    docs: {
      label: 'Archive and standard snapshots',
      url: `${DOCS}/compute/docs/disks/snapshots`,
    },
  },
];

const waf = finopsAssessment('2026-12-28', [
  capability(
    'data-ingestion',
    'partly',
    'What exists and how much it is used arrives every day from three clouds, in one form. Billing data does not, so costs are list prices.'
  ),
  capability(
    'allocation',
    'partly',
    'Each finding goes to the owner that a label or tag names. Nothing makes people set that label.'
  ),
  capability(
    'reporting-analytics',
    'partly',
    'Owners get their own list every week, and the tables can be queried. There is no report for finance or for management.'
  ),
  capability(
    'anomaly-management',
    'open',
    'A resource that nobody uses is not an anomaly. A sudden rise in cost would pass here unseen.'
  ),
  capability(
    'forecasting',
    'open',
    'What an owner lets go is not passed on to whoever forecasts the spend.'
  ),
  capability(
    'kpis-benchmarking',
    'partly',
    'Findings, answers and clean-ups are kept for 400 days, so you can count them by team. No measure is worked out for you.'
  ),
  capability(
    'usage-optimization',
    'partly',
    'It finds what is not used at all, asks, and cleans up. It does not say that a busy machine is too large, or turn one off at night.'
  ),
  capability(
    'rate-optimization',
    'open',
    'A machine that stops can leave a commitment without use. Nothing here warns the owner of that.'
  ),
  capability(
    'architecting-workload-placement',
    'open',
    'The same waste comes back when the template that made it stays as it is. Nothing here looks for the cause.'
  ),
  capability(
    'governance-policy-risk',
    'partly',
    'One set of rules holds for all: 30 days, a keep label, a person’s yes, and a snapshot. No rule says what happens when an owner never answers.'
  ),
  capability(
    'automation-tools-services',
    'partly',
    'Looking, sorting, asking and cleaning up run by themselves, and only the decision does not. If that is worth its cost is not measured.'
  ),
  capability(
    'intersecting-disciplines',
    'open',
    'An old disk can matter to security, to an audit or in a legal case. Nobody from there is asked before it goes.'
  ),
]);

const deploymentSteps = [
  'Decide on the two labels first: one that names the owner, and one that says keep. A scan of resources without owners only makes a list nobody answers.',
  'Switch on two APIs in the FinOps project by hand: Service Usage and Cloud Resource Manager. Terraform needs them before it can switch on the rest.',
  'Save the file as main.tf and fill in its variables. Leave cleanup_folder_ids empty. You need the right to give out roles in the organization. Then run terraform apply.',
  'In each AWS account, make a role that trusts accounts.google.com. Put the number from the output scan_identity in the conditions accounts.google.com:sub and accounts.google.com:aud, and the audience your scan asks for in accounts.google.com:oaud. AWS CloudFormation StackSets can make the role in many accounts at once.',
  'In Microsoft Entra ID, register an app. Add a federated credential with the issuer https://accounts.google.com, the same number as subject, and the audience api://AzureADTokenExchange. Give the app the Reader role.',
  'Build the containers for the scan, the classifier, the digest and the page, and put their addresses with digest in job_image and page_image. Add the key of your mail service to the secret from the output mail_secret.',
  'Make the page show people their own findings only, and take the name of the person from the signed header of Identity-Aware Proxy and not from the form.',
  'Let it run for four weeks without the clean-up. Look at every finding with its owner, and correct the classifier where it was wrong.',
  'Write the clean-up container. Before it deletes a disk, it has to check four things again: the answer is there, the disk is still attached to nothing, it has no keep label, and the snapshot is ready. When one is missing, it skips the disk and says why.',
  'Put one test folder in cleanup_folder_ids and apply again. Let one test disk go, then restore it from its snapshot. Add other folders after that.',
];

// Seconds of work in a month: half an hour of scan and five minutes of
// classifier each day, and five minutes of digest on about four Mondays.
const JOB_SECONDS = 30 * (30 + 5) * 60 + 4 * 5 * 60;

const costAnalysis = {
  region: 'Iowa (us-central1)',
  checkedOn: '2026-12-28',
  source: GCP_PRICES,
  lines: [
    costLine(
      'Archive snapshots of deleted disks',
      1500,
      'GB',
      0.019,
      'Ten disks a month with 50 GB of data each, kept for 90 days. That is thirty snapshots at any time.'
    ),
    costLine(
      'Cloud Run jobs, CPU',
      JOB_SECONDS / 1000,
      'thousand vCPU-seconds',
      0.018,
      'Half an hour of scan and five minutes of classifier a day, and the weekly digest, on one virtual CPU.'
    ),
    costLine(
      'Cloud Run jobs, memory',
      JOB_SECONDS / 2 / 1000,
      'thousand GB-seconds',
      0.002,
      'On 512 MB.'
    ),
    costLine('Cloud Scheduler', 3, 'jobs', 0.1),
    costLine('Secret Manager', 1, 'secret version', 0.06),
  ],
  assumptions: [
    'An estate with about 200 machines and 500 disks in three clouds. No free tier is counted for these lines.',
    'The snapshots are nearly all of it. They start at zero, and reach this amount after three months.',
    'A snapshot is billed by the data in it, after compression, and not by the size of the disk.',
    'Cents each, so not listed: the tables and queries in BigQuery, the answer page, the log, and reading measurements from Cloud Monitoring and Amazon CloudWatch.',
    'Cloud Asset Inventory is free, and so are the recommendations for idle machines.',
    'What your mail service costs is not in here.',
    'On-demand prices in US dollars, before tax and before any discount you have.',
  ],
  optimizations: [
    'Delete a snapshot when its 90 days are over. The digest lists them, and each one is billed until a person removes it.',
    'Stay with archive snapshots. A standard one costs $0.05 for each GB in place of $0.019. An archive one takes longer to restore, and restoring it costs $0.019 for each GB.',
    'Keep each snapshot in the region of its disk. Another region adds a charge for moving the data.',
    'Read the measurements of machines once a day and not every hour. Both monitoring services charge for what you ask.',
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
