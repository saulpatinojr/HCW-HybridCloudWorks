/**
 * The deep dive of "RI & Savings Plan Automation": its services, how it stands
 * against the FinOps Framework and how to build it. It proposes and reminds; a
 * person approves and buys.
 *
 * Loaded only when somebody opens the design (see ../../index.js). What every
 * field means: docs/content/design-details.md.
 */
import terraformCode from './main.tf?raw';
import {
  GCP_TERRAFORM_CHECKED,
  capability,
  finopsAssessment,
  iconsOf,
} from '@/lib/designDetails/authoring';

const GOOGLE = 'https://docs.cloud.google.com';
const LEARN = 'https://learn.microsoft.com/en-us/azure/cost-management-billing';
const aws = iconsOf('aws');
const azure = iconsOf('azure');
const gcp = iconsOf('gcp');

// The `steps` of a service are the numbers of "How it works" it takes part in.
const serviceDetails = [
  {
    id: 'aws-savings-plans',
    name: 'AWS Savings Plans',
    icon: aws('savings-plans'),
    steps: [1],
    summary:
      'A promise to AWS to use a set amount of compute every hour for one or three years, at a lower price. Reserved Instances are handled the same way here.',
    settings: [
      'The design reads what your use costs in an hour. It has no key for your AWS account, so it cannot buy there.',
      'AWS takes a plan back only within seven days and in the same calendar month, up to $100 an hour, and only so many times.',
      'After approval a person buys it in the AWS console.',
    ],
    docs: {
      label: 'Returning a Savings Plan',
      url: 'https://docs.aws.amazon.com/savingsplans/latest/userguide/return-sp.html',
    },
  },
  {
    id: 'azure-reservations',
    name: 'Azure Reservations',
    icon: azure('reservations'),
    steps: [1],
    summary:
      'One or three years of a certain resource on Azure, at a lower price. Azure savings plans, which are an amount for each hour, are handled the same way here.',
    settings: [
      'Azure renews a reservation by itself unless you switch that off. Clear the renewal setting on each one, or a purchase happens that nobody approved.',
      'A savings plan cannot be canceled or refunded.',
      'Azure’s cost files are by day and not by hour. A day divided by 24 hides quiet nights, so read the Azure proposals with more care.',
      'The design has no key for your Azure account. After approval a person buys in the Azure portal.',
    ],
    docs: {
      label: 'Renewal of reservations, and how to switch it off',
      url: `${LEARN}/reservations/reservation-renew`,
    },
  },
  {
    id: 'committed-use-discounts',
    name: 'Google Cloud committed use discounts',
    icon: gcp('compute-engine'),
    steps: [1],
    summary:
      'The same idea on Google Cloud: an amount of spend for each hour, or a set of machines in one region, for a fixed term.',
    settings: [
      'A commitment on spend cannot be canceled. You pay for it to the end of the term, used or not.',
      'A commitment on machines can be set to renew by itself. Leave that off.',
      'Buying a commitment on spend takes the role Billing Account Administrator. None of the accounts that this design makes has it.',
      'After approval a person buys it in the Google Cloud console.',
    ],
    docs: {
      label: 'Commitments on spend',
      url: `${GOOGLE}/docs/cuds-spend-based`,
    },
  },
  {
    id: 'bigquery',
    name: 'BigQuery',
    icon: gcp('bigquery'),
    steps: [1, 2, 3, 4],
    summary:
      'Holds one table for each question: what was used, what is on offer, what you have, what was proposed, and what people decided.',
    settings: [
      'You load the use: one row for each hour, cloud and kind of commitment, with what it costs on demand. The loading is not part of the Terraform.',
      'People write the terms on offer, from your own agreements. No price of a provider is built in.',
      'Only people can write prices, decisions and commitments. The jobs can read them.',
      'Hours older than 120 days are deleted by themselves.',
      'When a cloud has sent nothing for four days, the daily check fails and sends an email.',
    ],
    docs: {
      label: 'Partitioned tables',
      url: `${GOOGLE}/bigquery/docs/partitioned-tables`,
    },
  },
  {
    id: 'simulation-job',
    name: 'Simulation job on Cloud Run',
    icon: gcp('cloud-run'),
    steps: [2],
    summary:
      'Finds the use that is always there, takes off what is covered already, and works out each term on offer for the rest. It writes a proposal and buys nothing.',
    settings: [
      'Steady use is what 95 of 100 hours reach. It takes the lowest of the last 30, 60 and 90 days.',
      'It aims to cover 75% of that. You can set the target from 70% to 85%.',
      'The break-even month is when on demand would have cost as much as the whole term. If the use ends before that month, the term costs more than on demand would have.',
      'The term that breaks even first is listed first. That is a rule for low risk, and not always the lowest price.',
      'It looks back only. A move or a shutdown you are planning is not in the numbers.',
    ],
    docs: {
      label: 'Create Cloud Run jobs',
      url: `${GOOGLE}/run/docs/create-jobs`,
    },
  },
  {
    id: 'proposal',
    name: 'Proposal email from Cloud Monitoring',
    icon: gcp('integration-services'),
    steps: [3],
    summary:
      'Tells finance and the platform team that a proposal waits for them. The options are in the table, and the decision is theirs.',
    settings: [
      'The job writes one line to its log, and an alert on that line sends the email. It says that nothing was bought.',
      'Approved or declined goes into the table decisions, with a name and a date.',
      'An approval starts nothing. A person buys in the console of that cloud, and then adds the new term to the table commitments.',
      'The table does not check who may decide. Agree on two people for each decision, one from finance and one from the platform team.',
    ],
    docs: {
      label: 'Alerts on log lines',
      url: `${GOOGLE}/logging/docs/alerting/log-based-alerts`,
    },
  },
  {
    id: 'cloud-scheduler',
    name: 'Cloud Scheduler',
    icon: gcp('developer-tools'),
    steps: [4],
    summary: 'Starts the expiry monitor every day at 07:00 UTC.',
    settings: [
      'Its account may start that one job and nothing else.',
      'It does not start the simulation. The monitor does that, or you do it by hand.',
    ],
    docs: {
      label: 'Run Cloud Run jobs on a schedule',
      url: `${GOOGLE}/run/docs/execute/jobs-on-schedule`,
    },
  },
  {
    id: 'expiry-monitor',
    name: 'Expiry monitor on Cloud Run',
    icon: gcp('cloud-run'),
    steps: [4],
    summary:
      'Reads the end dates every morning. When a term ends within 60 days, it says so and starts a new simulation.',
    settings: [
      'It knows only the commitments that people wrote into the table. One that nobody wrote down gets no reminder.',
      'The new simulation leaves out the term that ends, so the proposal shows what a renewal should look like today.',
      'It also flags commitments that cover more than the average hour used three days ago, at most once in 30 days.',
      'Its account may run queries, write reminders and start the simulation. It cannot renew, change or buy anything.',
    ],
    docs: {
      label: 'What each Cloud Run role may do',
      url: `${GOOGLE}/run/docs/reference/iam/roles`,
    },
  },
];

const waf = finopsAssessment('2026-12-28', [
  capability(
    'data-ingestion',
    'partly',
    'Three clouds share one table, and a cloud that stops sending raises an error. Loading the use is left to you.'
  ),
  capability(
    'allocation',
    'open',
    'A commitment is bought for everybody. Which team gets the lower price, and which one pays for the unused part, is not worked out.'
  ),
  capability(
    'reporting-analytics',
    'partly',
    'Proposals, decisions and commitments are in tables that keep their history. There is no report on top of them.'
  ),
  capability(
    'anomaly-management',
    'partly',
    'A commitment that is not used in full is flagged, three days later. Other surprises on the bill are not looked for.'
  ),
  capability(
    'planning-estimating',
    'partly',
    'Every option comes with its cost for each hour and its break-even month. Changes you are planning are not part of it.'
  ),
  capability(
    'forecasting',
    'open',
    'It looks back 90 days and takes that as the future. Nothing here expects growth or a season.'
  ),
  capability(
    'budgeting',
    'open',
    'An approved term does not reach any budget by itself. The one budget in the Terraform is for the design itself.'
  ),
  capability(
    'kpis-benchmarking',
    'partly',
    'Coverage has a target that every proposal works toward. How well past commitments did is not measured.'
  ),
  capability(
    'usage-optimization',
    'open',
    'An idle machine counts as steady use here. Shrink and switch off first, or you commit to waste.'
  ),
  capability(
    'rate-optimization',
    'partly',
    'It looks at all three clouds together, checks for unused commitments every day and warns 60 days before one ends. It leaves out negotiated discounts, spot prices and the rate you really pay.'
  ),
  capability(
    'licensing-saas',
    'open',
    'Software contracts and their end dates are not in the tables.'
  ),
  capability(
    'governance-policy-risk',
    'partly',
    'The target has a lower and an upper limit, and decisions are written down with a name. Nothing stops a person with rights in a cloud from buying without one.'
  ),
  capability(
    'automation-tools-services',
    'partly',
    'The math and the reminders run by themselves. Loading use, reading prices and buying do not, and buying should not.'
  ),
  capability(
    'intersecting-disciplines',
    'partly',
    'Finance and the platform team get the same proposal with the same numbers. When they meet, and who has the last word, is up to them.'
  ),
]);

const deploymentSteps = [
  'Agree on who decides, who buys and what target you want. Nothing in this design buys, so without those people it only sends emails.',
  'Switch off automatic renewal on the commitments you have. Azure switches it on for a new reservation unless you say no.',
  'Take a project of its own. Switch on the Cloud Resource Manager and Service Usage APIs there by hand, because Terraform needs both to start. For the budget you need the role Billing Account Costs Manager or Billing Account Administrator.',
  'Save the file as main.tf, fill in its variables and run terraform apply. Read the plan: it has tables, two jobs, a schedule, alerts and a budget, and no commitment.',
  'Load 90 days of use into use_hourly, then add to it every day. Give each kind of commitment a scope, and use the same words in every table. Count use at its on-demand price, also when a commitment covers it.',
  'Write the terms you can get into the table terms, with the day you read them. A price_ratio of 0.9 means that you pay 90 cents for what costs a dollar on demand.',
  'Write every commitment you have into the table commitments, with its end date.',
  'Run the simulation once by hand. Check one proposal with a calculator, and check the steady use against the graphs of that cloud.',
  'Write the decision into the table decisions. If it is approved, a person buys in the console of that cloud and adds the new term to the table commitments.',
];

export default {
  serviceDetails,
  waf,
  terraformCode,
  terraformChecked: GCP_TERRAFORM_CHECKED,
  deploymentSteps,
  leftOut: {
    cost: 'Less than one dollar a month, so there is no table of lines. At list price in Iowa (us-central1), the timer costs $0.10, and two minutes a day on Cloud Run about 7 cents. BigQuery reads and keeps so little that it adds cents. The commitments themselves are a cost of their own, and only you know which ones you will buy.',
  },
};
