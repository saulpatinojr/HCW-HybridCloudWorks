/**
 * The deep dive of "Event-Driven Serverless Integration Mesh": its services,
 * its Well-Architected assessment, how to build it and what it costs.
 *
 * Loaded only when somebody opens the design (see ../../index.js). What every
 * field means: docs/content/design-details.md.
 */
import terraformCode from './main.tf?raw';
import {
  AZURE_PRICES,
  TERRAFORM_CHECKED,
  azureAssessment,
  cost,
  costLine,
  iconsOf,
  operations,
  performance,
  reliability,
  security,
} from '@/lib/designDetails/authoring';

const LEARN = 'https://learn.microsoft.com/en-us/azure';
const icon = iconsOf('azure');

// The `steps` of a service are the numbers of "How it works" it takes part in.
const serviceDetails = [
  {
    id: 'event-grid',
    name: 'Azure Event Grid',
    icon: icon('event-grid-topics'),
    steps: [1, 2, 3],
    summary:
      'Takes in every event and hands a copy to each subscriber whose filter fits. The app that publishes does not know who listens.',
    settings: [
      'A system topic for files that arrive in a storage account you already have, and a custom topic for the events of your own apps.',
      'Three subscriptions: new files by event type, commands by event type, and news by the start of the subject.',
      'Events are CloudEvents, a format that can carry the traceparent of a request.',
      'Your apps publish with a managed identity. The topic refuses access keys.',
      'Ten tries within 24 hours. What still fails is kept in a storage container.',
      'Events can arrive twice or in another order, so your code has to allow for both.',
    ],
    docs: {
      label: 'How Event Grid delivers and tries again',
      url: `${LEARN}/event-grid/delivery-and-retry`,
    },
  },
  {
    id: 'service-bus',
    name: 'Azure Service Bus',
    icon: icon('service-bus'),
    steps: [3, 4],
    summary:
      'Holds the commands, which are the work that must not be lost. A command waits in the queue until a function has finished it.',
    settings: [
      'Standard tier. This design does not need Premium: queues, dead letters, duplicate detection and sign-in without keys are all in Standard.',
      'Take Premium, at about $677 a month for each messaging unit, when you need a private endpoint, messages over 256 KB, or capacity that is yours alone.',
      'Duplicate detection looks back 24 hours, as long as Event Grid keeps trying. It drops a second delivery of the same event. It does not know when your app publishes the same order twice.',
      'After ten failed tries, or 14 days, a command moves to the dead-letter queue and waits for a person.',
      'Access keys are off. Event Grid may only send, and to this queue only.',
    ],
    docs: {
      label: 'Service Bus as a receiver of Event Grid events',
      url: `${LEARN}/event-grid/handler-service-bus`,
    },
  },
  {
    id: 'functions',
    name: 'Azure Functions',
    icon: icon('function-apps'),
    steps: [2, 4],
    summary:
      'Runs your code when there is something to do, and nothing when there is not. One app reacts to events and another works through the queue.',
    settings: [
      'Two apps on Flex Consumption, with 512 MB for each instance and at most 40 instances for each app.',
      'The first call after a quiet time waits for an instance to start, because none is kept ready.',
      'The command handler signs in to Service Bus with its managed identity. It has the Data Owner role, because counting the messages that wait takes more than reading them.',
      'Event Grid calls the event handler with a system key, which it fetches from the function app by itself.',
      'Publishing passwords are off, so code is deployed with your Entra sign-in.',
    ],
    docs: {
      label: 'Flex Consumption plan',
      url: `${LEARN}/azure-functions/flex-consumption-plan`,
    },
  },
  {
    id: 'application-insights',
    name: 'Application Insights',
    icon: icon('application-insights'),
    steps: [5],
    summary:
      'Shows one request as one line, from the app that published it, over the queue, to the function that finished it.',
    settings: [
      'The trace crosses Event Grid only when your app puts a traceparent on its events. The queue subscription copies it into the message.',
      'Everything that sends traces signs in with a managed identity. The key in the connection string is not accepted.',
      'Data goes to a Log Analytics workspace and is kept for 90 days, which costs nothing extra.',
      'It stops at 1 GB a day, so a loop in your code cannot run up the bill.',
    ],
    docs: {
      label: 'Tracing across Event Grid',
      url: `${LEARN}/event-grid/troubleshoot-issues`,
    },
  },
  {
    id: 'azure-monitor-alert',
    name: 'Azure Monitor alert',
    icon: icon('alerts'),
    steps: [3],
    summary:
      'Sends an email as soon as one command lands in the dead-letter queue. Without it, that work would be lost in silence.',
    settings: [
      'Looks every 5 minutes at the number of dead letters in the queue, and speaks up at the first one.',
      'Closes by itself once the dead-letter queue is empty again.',
      'It watches the queue only. Events that Event Grid could not deliver are kept in storage, and nobody is told about them yet.',
    ],
    docs: {
      label: 'Metrics of Azure Service Bus',
      url: `${LEARN}/service-bus-messaging/monitor-service-bus-reference`,
    },
  },
  {
    id: 'storage-account',
    name: 'Azure Storage account',
    icon: icon('storage-accounts'),
    steps: [],
    summary:
      'A function app cannot run without one. It holds the code of both apps and the events that nobody took.',
    settings: [
      'A container of its own for the code of each app, and one for undelivered events.',
      'Copies in three availability zones, and deleted files can be brought back for 7 days.',
      'Account keys are off: the functions and Event Grid get in with a role.',
      'It has a public address, because this design has no virtual network.',
    ],
    docs: {
      label: 'Storage for Azure Functions',
      url: `${LEARN}/azure-functions/storage-considerations`,
    },
  },
];

const waf = azureAssessment('2026-12-28', [
  reliability(
    'RE:01',
    'reliability/simplify',
    'Keep the design simple',
    'met',
    'Each service has one job, Azure runs all of them, and there is no server or network to look after.'
  ),
  reliability(
    'RE:05',
    'reliability/redundancy',
    'Add redundancy',
    'partly',
    'Service Bus and the storage account span availability zones. The function apps do not, because that keeps two instances running for each function all day.'
  ),
  reliability(
    'RE:06',
    'reliability/scaling',
    'Scale in time',
    'met',
    'Each function app adds instances as its work grows, up to 40, and the queue holds what they have not reached yet.'
  ),
  reliability(
    'RE:07',
    'reliability/self-preservation',
    'Heal by itself',
    'met',
    'A failed delivery is tried up to ten times, a second copy is dropped at the queue, and what still fails is kept for a person.'
  ),
  reliability(
    'RE:09',
    'reliability/disaster-recovery',
    'Plan for losing the region',
    'open',
    'There is one region. Commands that wait in the queue are out of reach until it is back, and no plan is written.'
  ),
  reliability(
    'RE:10',
    'reliability/monitoring',
    'Watch its health',
    'partly',
    'An alert speaks up at the first dead letter. A function that keeps failing, or an event that was not delivered, does not wake anybody.'
  ),
  security(
    'SE:04',
    'security/segmentation',
    'Separate the parts',
    'partly',
    'Each function app has its own identity and its own rights. Both share one storage account, and no network separates anything.'
  ),
  security(
    'SE:05',
    'security/identity-access',
    'Limit who can do what',
    'partly',
    'Access keys are off on the topic, the queue, the storage and the traces. The command handler has more rights on Service Bus than reading needs.'
  ),
  security(
    'SE:06',
    'security/networking',
    'Control traffic both ways',
    'open',
    'Every service answers on its public name, and nothing filters where a call comes from. A private network would need Service Bus Premium.'
  ),
  security(
    'SE:07',
    'security/encryption',
    'Encrypt data',
    'met',
    'TLS 1.2 or newer on every hop. Azure encrypts events, messages, files and traces at rest, with its own keys.'
  ),
  security(
    'SE:08',
    'security/harden-resources',
    'Harden every part',
    'partly',
    'Keys, publishing passwords and old TLS versions are off. The public addresses are not.'
  ),
  security(
    'SE:09',
    'security/application-secrets',
    'Protect secrets',
    'partly',
    'One secret is left, the system key Event Grid calls the function with. The platform keeps it, but nothing changes it on a schedule.'
  ),
  security(
    'SE:10',
    'security/monitor-threats',
    'Detect threats',
    'open',
    'Traces show what your code did, not who tried to get in. Microsoft Defender for Cloud and the access logs of these services are not switched on.'
  ),
  cost(
    'CO:02',
    'cost-optimization/cost-model',
    'Keep a cost model',
    'met',
    'The lines of the monthly cost are on this page, for one million events, with each price and the day it was read.'
  ),
  cost(
    'CO:04',
    'cost-optimization/set-spending-guardrails',
    'Set spending guardrails',
    'partly',
    'Instances and traces have a ceiling, and a budget emails you at 80% spent and at 100% forecast. The budget does not stop anything.'
  ),
  cost(
    'CO:05',
    'cost-optimization/get-best-rates',
    'Get the best rates',
    'partly',
    'Service Bus is on the lowest tier that has duplicate detection. A savings plan for the functions was not compared.'
  ),
  cost(
    'CO:06',
    'cost-optimization/align-usage-to-billing-increments',
    'Fit the use to the bill',
    'partly',
    'Events stay far under the 64 KB that one operation covers. A function run is billed for a second at least, so very short runs pay for time they do not use.'
  ),
  cost(
    'CO:08',
    'cost-optimization/optimize-environment-costs',
    'Spend less outside production',
    'partly',
    'A test copy that nobody uses costs little more than the base price of Service Bus. No test copy is described here.'
  ),
  cost(
    'CO:10',
    'cost-optimization/optimize-data-costs',
    'Spend less on data',
    'partly',
    'Traces have a daily limit and are kept only as long as that is free. Every trace is collected and not a share of them, and undelivered events are never cleaned up.'
  ),
  cost(
    'CO:12',
    'cost-optimization/optimize-scaling-costs',
    'Scale with the cost in mind',
    'met',
    'The function apps go down to nothing when there is no work, and each has a limit on the way up.'
  ),
  operations(
    'OE:05',
    'operational-excellence/infrastructure-as-code-design',
    'Build it from code',
    'met',
    'Everything in the diagram is in one Terraform file. It takes two applies, because Event Grid needs the function to be there first.'
  ),
  operations(
    'OE:07',
    'operational-excellence/observability',
    'Monitor the whole of it',
    'partly',
    'Both functions send their traces to one place. The part before Event Grid is there only when your apps send a traceparent.'
  ),
  operations(
    'OE:10',
    'operational-excellence/enable-automation',
    'Automate the routine',
    'partly',
    'Scaling and trying again run by themselves. Sending dead letters and undelivered events back in is work by hand.'
  ),
  operations(
    'OE:11',
    'operational-excellence/safe-deployments',
    'Release in small steps',
    'open',
    'New code replaces the old for every event at once, and there is no second environment to try it in first.'
  ),
  performance(
    'PE:03',
    'performance-efficiency/select-services',
    'Pick the right services',
    'met',
    'News is pushed in moments by Event Grid, and work that must wait its turn is in a queue made for it.'
  ),
  performance(
    'PE:04',
    'performance-efficiency/monitoring',
    'Measure performance',
    'partly',
    'Traces show how long each function takes. No target is set for how old a command in the queue may get.'
  ),
  performance(
    'PE:05',
    'performance-efficiency/scale-partition',
    'Scale well',
    'met',
    'The two function apps scale apart from each other, each on its own work, so a flood of news does not hold up the commands.'
  ),
  performance(
    'PE:07',
    'performance-efficiency/optimize-code-infrastructure',
    'Hand work to the platform',
    'met',
    'Filtering, fan-out, trying again and dropping second deliveries are settings of Azure services, not code of yours.'
  ),
]);

const deploymentSteps = [
  'Save the file as main.tf and fill in its variables. Leave event_function_deployed at false. The storage account you name as the source has to be in the same region as location.',
  'Run terraform apply, signed in as somebody who may give out roles on the subscription. It builds everything but the two subscriptions that push to a function.',
  'Deploy your code. The Event Grid function goes to the event handler, under the name you gave in event_function_name. The Service Bus function goes to the command handler, with ServiceBus as its connection and the queue name from COMMAND_QUEUE_NAME.',
  'Set event_function_deployed to true and apply again. Event Grid now finds the function and starts to push.',
  'Point your apps at the address in the output topic_endpoint. They publish CloudEvents with their managed identity, and put the traceparent of the request on each event.',
  'Publish one event of each kind and upload one file. Follow each of them in Application Insights to the function that took it.',
  'Send a command that your code cannot do, and wait for the email about the dead letter. Then agree who empties the dead-letter queue and who looks at the undelivered events.',
];

const costAnalysis = {
  region: 'East US 2',
  checkedOn: '2026-12-28',
  source: AZURE_PRICES,
  lines: [
    costLine(
      'Service Bus Standard, base price',
      1,
      'month',
      10,
      'The first 13 million operations of the month are in it.'
    ),
    costLine(
      'Event Grid, 2 million operations with the first 100,000 free',
      19,
      'blocks of 100,000',
      0.06,
      'One operation to publish an event and one to deliver it. Filters on type and on the start of the subject are free.'
    ),
    costLine(
      'Function run time, with the first 100,000 GB-seconds free',
      4,
      'blocks of 100,000 GB-seconds',
      2.6,
      'One million runs of a second each, on 512 MB.'
    ),
    costLine('Function runs, 1 million with the first 250,000 free', 0.75, 'million', 0.4),
    costLine('Application Insights, 10 GB with the first 5 free', 5, 'GB', 2.76),
  ],
  assumptions: [
    'One million events a month, each delivered once: 200,000 commands through the queue and 800,000 straight to the event handler.',
    'Every run lasts up to a second, which is the least a run is billed for, and each has an instance to itself. Runs that share an instance cost less.',
    'Nothing else in the subscription uses the free amounts.',
    'Not listed: the storage account, which holds little more than your code, and the alert, which is inside the first ten that Azure Monitor gives for free.',
    'Pay-as-you-go prices in US dollars, before tax and before any discount you have.',
  ],
  optimizations: [
    'Keep a share of the traces and not all of them. At ten times the events, the traces cost more than everything else here.',
    'Let one instance handle several events at the same time when your code mostly waits for other services.',
    'Filter by event type or by the start of the subject. Filters on the data inside an event are billed as operations.',
    'Stay on Service Bus Standard until you need what only Premium has.',
  ],
};

export default {
  serviceDetails,
  waf,
  terraformCode,
  terraformChecked: TERRAFORM_CHECKED,
  deploymentSteps,
  costAnalysis,
};
