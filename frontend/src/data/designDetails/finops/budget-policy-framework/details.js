/**
 * The deep dive of "Budget & Policy Framework": its services, how far it
 * brings each capability of the FinOps Framework, and how to build it. It has
 * no monthly cost of its own worth a number; `leftOut.cost` says why.
 *
 * What every field means: docs/content/design-details.md.
 */
import terraformCode from './main.tf?raw';
import {
  GCP_TERRAFORM_CHECKED,
  capability,
  finopsAssessment,
  iconsOf,
} from '@/lib/designDetails/authoring';

const DOCS = 'https://docs.cloud.google.com';
const icon = iconsOf('gcp');

// The `steps` of a service are the numbers of "How it works" it takes part in.
const serviceDetails = [
  {
    id: 'budgets',
    name: 'Cloud Billing budgets',
    icon: icon('management-tools'),
    steps: [1],
    summary:
      'Compare the spend of this month, and Google’s forecast for it, with an amount you chose. They report. They do not stop a service or a charge.',
    settings: [
      'A budget covers the whole billing account, one folder, one project, or everything that carries the label cost-center with one value.',
      'A budget takes one label. The label has to be on the resources, because a label on a project does not count here.',
      'Each budget has four thresholds on what was spent, at 50%, 80%, 100% and 120%, and one at 100% of the forecast.',
      'For the budget of the whole account, Google also emails the billing administrators by itself. They hear of that one even when the function is broken.',
      'Google has another kind, the spend cap budget, which does pause a service. It covers one service in one project: Cloud Run, Cloud Run functions, the Gemini API or the Gemini Enterprise Agent Platform. It does not cover Compute Engine, so this design does not use it.',
    ],
    docs: {
      label: 'Create and edit budgets',
      url: `${DOCS}/billing/docs/how-to/budgets`,
    },
  },
  {
    id: 'pubsub',
    name: 'Pub/Sub',
    icon: icon('data-analytics'),
    steps: [2],
    summary:
      'Carries the report of every budget to the function. One topic serves all budgets, and each message says which one it is about.',
    settings: [
      'Cloud Billing sends a message several times a day with the budget’s total so far. It does so below every threshold too.',
      'A message can arrive twice or out of order. The function writes down each alert it gave, so an owner gets it once.',
      'When the function fails, the message is tried again.',
      'The first message of a new budget can take several hours.',
    ],
    docs: {
      label: 'Programmatic budget notifications',
      url: `${DOCS}/billing/docs/how-to/budgets-programmatic-notifications`,
    },
  },
  {
    id: 'guardrail-function',
    name: 'Cloud Run functions',
    icon: icon('cloud-run'),
    steps: [2, 3, 4],
    summary:
      'The guardrail function. It looks up whose budget it is, works out which threshold was passed, and acts only when the rules call that project a sandbox.',
    settings: [
      'The code is in the Terraform file, in Node.js 24, about 120 lines long. It was tried on made-up messages and never on a real billing account, so test it in one lab project first.',
      'The rules are one file in a Cloud Storage bucket: the owner of each budget, and if it is a sandbox. Terraform writes it. The function can read it and cannot change it.',
      'Its rights in projects cover one folder, the sandbox folder. If a rule names a production project by mistake, Google refuses the call.',
      'When you raise a budget or a new month starts, the next message lifts the limit on machine types. Stopped machines stay stopped until somebody starts them.',
      'It handles one message at a time, so two messages cannot act on one project together.',
    ],
    docs: {
      label: 'Control usage with budget notifications',
      url: `${DOCS}/billing/docs/how-to/control-usage`,
    },
  },
  {
    id: 'monitoring',
    name: 'Cloud Monitoring alerts',
    icon: icon('observability'),
    steps: [2],
    summary:
      'Turns the report that the function writes in its log into an email. The owner hears about every threshold, and finance from 100%.',
    settings: [
      'One alert for each budget goes to its owner. One alert for all of them goes to finance and to your chat channel.',
      'The email says how much is spent, what was stopped, and what still runs.',
      'You connect Slack or Google Chat by hand and give Terraform the name of the channel. Google Chat is still in preview.',
      'An alert of this kind sends at most 20 messages a day. With very many budgets, split the one for finance.',
      'A further alert tells you when the function itself fails.',
    ],
    docs: {
      label: 'Log-based alerting policies',
      url: `${DOCS}/logging/docs/alerting/log-based-alerts`,
    },
  },
  {
    id: 'organization-policy',
    name: 'Organization Policy',
    icon: icon('security-identity'),
    steps: [3],
    summary:
      'Refuses a new machine of a type that is not on your list, in a sandbox that has used 80% of its budget. The policy is always there, and a tag on the project switches it on.',
    settings: [
      'The list is yours. It starts with e2-micro, e2-small, e2-medium and e2-standard-2.',
      'It looks at a machine when somebody creates it. Machines that exist keep their type and keep running.',
      'What it can break: any script or test that creates a larger machine gets an error, with a sentence that says why.',
      'The function may put this one tag on projects of the sandbox folder. It has no right to edit a policy, which would be a right over the whole organization.',
      'A change of policy can take up to 15 minutes to work.',
    ],
    docs: {
      label: 'Organization policies with tags',
      url: `${DOCS}/resource-manager/docs/organization-policy/tags-organization-policy`,
    },
  },
  {
    id: 'compute-engine',
    name: 'Compute Engine',
    icon: icon('compute-engine'),
    steps: [4],
    summary:
      'At 100% of a sandbox budget, the function stops the machines that run there. It shuts them down and deletes nothing.',
    settings: [
      'What it can break: whatever the machine was doing ends, and what was only in its memory is gone. A long calculation starts from the beginning.',
      'A machine that somebody starts again is stopped at the next message, until the budget is raised or the month ends.',
      'Machines of an instance group are left alone, because the group would repair them right away. So are machines with a Local SSD, whose data a stop can wipe. The email names both.',
      'Disks and reserved addresses of a stopped machine still cost money. So does everything that is not a machine, such as a database.',
      'The function’s role has two permissions: list machines and stop them.',
    ],
    docs: {
      label: 'Stop or restart a Compute Engine instance',
      url: `${DOCS}/compute/docs/instances/stop-start-instance`,
    },
  },
];

const waf = finopsAssessment('2026-12-28', [
  capability(
    'data-ingestion',
    'open',
    'The budgets read Google’s own totals. No cost data is collected, and what you spend in AWS or Azure is not seen.'
  ),
  capability(
    'allocation',
    'partly',
    'Every budget has a scope and a named owner. A resource without the cost-center label is in no team’s budget, and nothing lists it.'
  ),
  capability(
    'reporting-analytics',
    'open',
    'A message says how much is spent on that day. There is no report to look at a trend or to compare teams.'
  ),
  capability(
    'anomaly-management',
    'open',
    'A threshold is not anomaly detection. A strange day early in the month stays unseen until half of the budget is gone. Google’s own anomaly alerts are a separate thing to set up.'
  ),
  capability(
    'planning-estimating',
    'open',
    'You type in the amounts. The design does not help to work out what a project should cost.'
  ),
  capability(
    'forecasting',
    'partly',
    'Google’s forecast of the month warns at 100%. Nobody compares it with what happened, and planned changes are not in it.'
  ),
  capability(
    'budgeting',
    'partly',
    'Budgets exist for each level, and owners hear when one is passed or will be. A reserve, a yearly plan and a review of the amounts are left to you.'
  ),
  capability(
    'kpis-benchmarking',
    'open',
    'Nothing counts how often budgets are passed or by how much, so teams cannot be compared.'
  ),
  capability(
    'usage-optimization',
    'partly',
    'It stops machines in a sandbox that reached its limit. It does not look for idle ones before that, and changes no sizes.'
  ),
  capability(
    'rate-optimization',
    'open',
    'Budgets are measured after credits. Nothing here buys a commitment, or checks that the ones you have are used.'
  ),
  capability(
    'governance-policy-risk',
    'met',
    'The rules are in one file, the people they concern hear about them, and the two limits are enforced where they are allowed. Each action is in a log.'
  ),
  capability(
    'automation-tools-services',
    'partly',
    'Warning, limiting and lifting the limit run by themselves. Nothing measures if that is worth the work it interrupts.'
  ),
  capability(
    'invoicing-chargeback',
    'open',
    'The total of a budget is not an invoice. No cost is posted to a cost center here.'
  ),
]);

const deploymentSteps = [
  'Put the sandbox and lab projects in a folder of their own, with nothing else in it. Everything automatic in this design happens in that folder.',
  'Switch on two APIs in the FinOps project by hand: Service Usage and Cloud Resource Manager. Terraform needs them before it can switch on the rest.',
  'Check your own rights. You need to manage budgets on the billing account, and to administer organization policies, tags and roles in the organization.',
  'Save the file as main.tf and fill in its variables. Start with one lab project of your own as the only sandbox, and with warnings for everything else.',
  'Run terraform apply. If you use a chat channel, connect it in Cloud Monitoring first and put its name in chat_channels.',
  'Publish a test message to the topic, in the format that Google’s page on budget notifications shows. Give it the budgetId of that lab project, from the output budget_ids, and a costAmount of 85% of the budget. Check that the email comes, and that a large machine is refused after 15 minutes.',
  'Start a small machine in the lab project and send a message with 105%. Check that the machine stops. Then send one with 10% and check that the limit is gone.',
  'Tell every sandbox owner what happens at 80% and at 100% before you add their project.',
  'Agree with finance who may raise a budget and how fast. An owner whose machines were stopped will ask on the same day.',
];

const leftOut = {
  cost: 'This design costs so little that a monthly figure would only mislead. Forty thousand runs of the function, each a second long, come to about one dollar at the list price for Iowa, read on December 28, 2026. Google also plans to charge for alerting policies, and says not before September 1, 2027.',
};

export default {
  serviceDetails,
  waf,
  terraformCode,
  terraformChecked: GCP_TERRAFORM_CHECKED,
  deploymentSteps,
  leftOut,
};
