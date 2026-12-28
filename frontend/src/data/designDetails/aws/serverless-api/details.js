/**
 * The deep dive of "Serverless API": its services, its Well-Architected
 * assessment, how to build it and what it costs.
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
    id: 'api-gateway',
    name: 'Amazon API Gateway',
    icon: icon('api-gateway'),
    steps: [1, 2],
    summary:
      'The front door. It turns away calls without a valid token, holds back a flood of requests, and hands the rest to the function of their route.',
    settings: [
      'An HTTP API and not a REST API. It costs $1.00 for each million requests in place of $3.50, and has all that this design uses.',
      'What it does not have: AWS WAF, usage plans, checks on the body of a request, and X-Ray traces of its own. Take a REST API when you need those.',
      '100 requests a second for the whole API, and 200 at once. AWS treats these as a target and not as a hard limit. A caller over it gets the answer 429.',
      'Every call goes to an access log, the refused ones too, with the reason.',
      'TLS 1.2 or newer. HTTP APIs accept nothing older.',
    ],
    docs: {
      label: 'HTTP API or REST API',
      url: `${DOCS}/apigateway/latest/developerguide/http-api-vs-rest.html`,
    },
  },
  {
    id: 'cognito',
    name: 'Amazon Cognito',
    icon: icon('cognito'),
    steps: [1],
    summary:
      'Signs people in and gives them the token that API Gateway checks. If you have a sign-in service already, name it in one variable and no user pool is built.',
    settings: [
      'People sign in with their email address and a password of 12 characters or more. A code from an authenticator app is offered and not required.',
      'A token for the API is good for one hour.',
      'The API takes access tokens and not ID tokens, because each route asks for a scope that only an access token has.',
      'The app client has no secret, since a web page or a phone app cannot keep one.',
      'Deletion protection is on, so nobody removes the user pool by accident.',
    ],
    docs: {
      label: 'JWT authorizers of an HTTP API',
      url: `${DOCS}/apigateway/latest/developerguide/http-api-jwt-authorizer.html`,
    },
  },
  {
    id: 'lambda',
    name: 'AWS Lambda',
    icon: icon('lambda'),
    steps: [2, 3, 5],
    summary:
      'Runs your code when a request arrives, and nothing in between. One function reads an order and another one creates it.',
    settings: [
      'Node.js 24 on Arm, which costs 20% less for each second than x86.',
      '256 MB of memory and at most 10 seconds. Both are a start: measure your own code and change them.',
      'At most 25 copies of each function at the same time, so one busy route cannot take the whole account. A new AWS account can have a quota that is too low for this. Set the variable to -1 there.',
      'The first call after a quiet time waits for a copy to start.',
      'The functions answer 501 until you deploy your own code over the placeholder.',
    ],
    docs: {
      label: 'Reserved concurrency',
      url: `${DOCS}/lambda/latest/dg/configuration-concurrency.html`,
    },
  },
  {
    id: 'execution-role',
    name: 'IAM execution role',
    icon: icon('iam-role'),
    steps: [3],
    summary:
      'Says what a function may do. Each function has a role of its own, so a fault in one route does not open the others.',
    settings: [
      'The function that reads an order may get one item from this table. It cannot write.',
      'The function that creates an order may put one item into this table. It cannot read or delete.',
      'Each role writes to the log of its own function and to no other.',
      'Lambda takes the role for the function and renews it, so no key is stored anywhere.',
    ],
    docs: {
      label: 'Lambda execution role',
      url: `${DOCS}/lambda/latest/dg/lambda-intro-execution-role.html`,
    },
  },
  {
    id: 'dynamodb',
    name: 'Amazon DynamoDB',
    icon: icon('dynamodb'),
    steps: [3, 4],
    summary:
      'Keeps the orders. You look one up by its ID, and AWS keeps copies of the table in three Availability Zones.',
    settings: [
      'On demand: you pay for each read and write, and nothing for reads and writes that do not happen.',
      'Point-in-time recovery is on. The table can go back to any second of the last 35 days, as a new table.',
      'Deletion protection is on.',
      'Encrypted at rest with a key that AWS owns, at no cost.',
      'The only key is the ID of the order. A list of the orders of one customer needs an index, which you add with your code.',
    ],
    docs: {
      label: 'Point-in-time recovery',
      url: `${DOCS}/amazondynamodb/latest/developerguide/Point-in-time-recovery.html`,
    },
  },
  {
    id: 'dynamodb-streams',
    name: 'DynamoDB Streams',
    icon: icon('dynamodb-streams'),
    steps: [4],
    summary:
      'Hands every change in the table to a third function, the stream processor. Use it for work that can happen a moment later, like a confirmation email.',
    settings: [
      'Each record holds the item before and after the change, and stays in the stream for 24 hours.',
      'When a batch fails, Lambda cuts it in half to find the bad change, tries five more times, and moves on.',
      'What it gave up on goes to a small Amazon SQS queue, and an alarm tells you. The message says where the change is in the stream. It does not hold the change itself.',
      'The same change can arrive twice, so your code has to allow for that.',
      'Reading the stream with Lambda is free. You pay for the runs.',
    ],
    docs: {
      label: 'What happens to changes that fail',
      url: `${DOCS}/lambda/latest/dg/services-dynamodb-errors.html`,
    },
  },
  {
    id: 'cloudwatch',
    name: 'Amazon CloudWatch',
    icon: icon('cloudwatch'),
    steps: [5],
    summary:
      'Keeps the logs and the numbers, and sends an email when callers get errors or a change could not be processed.',
    settings: [
      'All logs are JSON, so you can search them by route, status or request ID. They are kept for 30 days.',
      'When a function had to start first, its log says how long that took.',
      'One alarm for five or more server errors within five minutes, and one for the first failed change.',
      'The emails go through Amazon SNS. Nobody gets one until the address is confirmed.',
    ],
    docs: {
      label: 'Logs of an HTTP API',
      url: `${DOCS}/apigateway/latest/developerguide/http-api-logging.html`,
    },
  },
  {
    id: 'x-ray',
    name: 'AWS X-Ray',
    icon: icon('x-ray'),
    steps: [5],
    summary:
      'Keeps a sample of the runs as traces, which show how long a function took to start and to work.',
    settings: [
      'A trace begins at Lambda. An HTTP API does not send any.',
      'Lambda traces the first request of each second and 5% of the others. You cannot change that rate for a function.',
      'The calls to DynamoDB show up inside a trace only when your code is instrumented for it.',
      'It is the largest line of the bill in the example below. The stream processor sends no traces, to save that cost.',
    ],
    docs: {
      label: 'Lambda and AWS X-Ray',
      url: `${DOCS}/lambda/latest/dg/services-xray.html`,
    },
  },
];

const waf = awsAssessment('2026-12-28', [
  ops(
    1,
    'Observe from several sides',
    'partly',
    'Every call has a log line and a sample of them has a trace. The trace starts at Lambda, and nothing measures what a user sees.'
  ),
  ops(
    3,
    'Check each change',
    'partly',
    'All of it is in one Terraform file that can be reviewed. The pipeline that tests and deploys the code of the functions is left to you.'
  ),
  ops(
    4,
    'Release in small steps',
    'open',
    'New code replaces the old for every caller at once. There are no versions to send a small share of the calls to, and none to go back to.'
  ),
  ops(
    6,
    'Respond to events',
    'partly',
    'Two alarms say what went wrong and where to look first. They reach one address, and nothing is repaired by itself.'
  ),
  sec(
    2,
    'Manage identities',
    'met',
    'People come from one sign-in service and carry a token for an hour. The functions work with roles, and there is no key or password to store.'
  ),
  sec(
    3,
    'Give few permissions',
    'met',
    'Each route has a role with one action on one table. Only this API may call the functions, and each only for its own route.'
  ),
  sec(
    4,
    'Detect security events',
    'partly',
    'The access log keeps refused calls and the reason. No alarm watches them, and Amazon GuardDuty and AWS CloudTrail are left to the account.'
  ),
  sec(
    5,
    'Protect the network',
    'open',
    'The API answers on a public name and nothing inspects the requests, because AWS WAF does not work with an HTTP API. The rate limit is for all callers together.'
  ),
  sec(
    6,
    'Protect compute',
    'partly',
    'AWS patches the runtime and nobody can sign in to it. The code and its packages are not scanned or signed.'
  ),
  sec(
    8,
    'Protect stored data',
    'partly',
    'The table, the queue and the logs are encrypted with keys that AWS holds. You cannot see who used those keys, and the alarm messages have no encryption of yours.'
  ),
  sec(
    9,
    'Protect data in transit',
    'met',
    'Callers need TLS 1.2 or newer with a certificate that AWS looks after, and the functions call AWS services over TLS.'
  ),
  rel(
    1,
    'Know the quotas',
    'partly',
    'The request rate and the number of copies are set below the usual quotas. A new account can have less, and no alarm says when a quota is near.'
  ),
  rel(
    4,
    'Prevent failures between parts',
    'partly',
    'Later work runs from the stream and does not slow down the caller. Your code has to make sure that a repeated request creates one order and not two.'
  ),
  rel(
    5,
    'Withstand failures between parts',
    'partly',
    'Requests are throttled, functions keep no state, and every call has a time limit. When DynamoDB does not answer, the caller gets an error and no simpler answer.'
  ),
  rel(
    6,
    'Monitor the parts',
    'partly',
    'Errors and failed changes raise an alarm. Slow answers and throttled requests are measured, and nobody is told.'
  ),
  rel(
    7,
    'Follow the demand',
    'met',
    'Lambda starts a copy for each request that needs one, up to the limit you set, and the table is on demand. A load test of your own shows if the limit fits.'
  ),
  rel(
    9,
    'Back up data',
    'partly',
    'The table can go back to any second of the last 35 days. That copy is in the same account, and no restore has been tried.'
  ),
  rel(
    10,
    'Isolate faults',
    'met',
    'API Gateway, Lambda and DynamoDB each run in several Availability Zones, and each function has its own share of copies.'
  ),
  rel(
    13,
    'Plan for a disaster',
    'open',
    'There is one region. When it is down, so is the API, and no recovery time is agreed.'
  ),
  perf(
    1,
    'Set performance targets',
    'open',
    'No target says how fast an answer has to be, so there is nothing to measure the first call after a quiet time against.'
  ),
  perf(
    2,
    'Choose compute',
    'partly',
    'Short runs on Arm fit an API that is quiet at times. The 256 MB of memory is a start and not a measured size.'
  ),
  perf(
    3,
    'Choose data stores',
    'partly',
    'DynamoDB suits looking up one order by its ID. There is no index for other questions and no cache for orders that are read often.'
  ),
  perf(
    5,
    'Measure and improve',
    'partly',
    'The time of every request is in the access log. No load test is described, and nobody is asked to look at the numbers.'
  ),
  costs(
    2,
    'Monitor the cost',
    'partly',
    'Everything carries a tag, and a budget emails you at 80% spent and at 100% forecast. The budget counts the whole account, and cost for each order is not worked out.'
  ),
  costs(
    5,
    'Compare cost of services',
    'met',
    'Every line of the monthly cost is on this page with its price, and an HTTP API was picked over a REST API that costs more than three times as much.'
  ),
  costs(
    6,
    'Pick the right size',
    'partly',
    'Requests, reads and writes are paid one by one. The memory of the functions has not been set from measurements.'
  ),
  costs(
    8,
    'Match supply to demand',
    'met',
    'Nothing runs between requests, and a rate limit and a limit on copies hold back a flood.'
  ),
  sus(
    2,
    'Provision only what is needed',
    'met',
    'The functions exist while there is a request, and the stream processor starts when something changed.'
  ),
  sus(
    3,
    'Use resources well',
    'partly',
    'Arm processors do the work. How much of the memory is used has not been measured.'
  ),
  sus(
    4,
    'Keep less data',
    'partly',
    'Logs are deleted after 30 days. Orders are kept forever, because only you know how long you need them.'
  ),
]);

const deploymentSteps = [
  'Look up the Lambda quota "Concurrent executions" in Service Quotas. This design reserves 75 and AWS wants 100 left over. With less than 175, set reserved_concurrency to -1.',
  'Save the file as main.tf and fill in its variables. If you have a sign-in service already, name it in jwt_issuer. If a website calls the API, put its address in web_origins.',
  'Run terraform apply. Then open the email from Amazon SNS and confirm the address, or no alarm will reach you.',
  'Deploy your code to the functions in the output function_names. Terraform leaves the code alone from then on. Make the function that creates an order safe to call twice with the same request.',
  'Call the API without a token and check that the answer is 401. Then sign in, call it with the access token, and find that call in the access log and in X-Ray.',
  'Create an order and check that the stream processor saw it. Then make it fail on purpose and wait for the email about the failed change.',
  'Restore the table to a new one, once, and write down how long it took. Deletion protection has to be switched off before terraform destroy can remove the table and the user pool.',
];

const costAnalysis = {
  region: 'US East (N. Virginia)',
  checkedOn: '2026-12-28',
  source: AWS_PRICES,
  lines: [
    costLine('HTTP API requests', 5, 'million', 1),
    costLine(
      'Lambda requests',
      6,
      'million',
      0.2,
      'One for each API request, and one for each change in the table at most.'
    ),
    costLine(
      'Lambda run time on Arm',
      1.5,
      'blocks of 100,000 GB-seconds',
      1.33334,
      'Six million runs of a tenth of a second each, on 256 MB.'
    ),
    costLine('DynamoDB reads', 4, 'million', 0.125, 'Items up to 4 KB, always the newest version.'),
    costLine('DynamoDB writes', 1, 'million', 0.625, 'Items up to 1 KB.'),
    costLine('DynamoDB storage', 10, 'GB', 0.25),
    costLine('Point-in-time recovery', 10, 'GB', 0.2, 'Billed by the size of the table.'),
    costLine('CloudWatch logs', 10, 'GB', 0.5, 'About 2 KB for each request.'),
    costLine(
      'X-Ray traces',
      3.7,
      'million',
      5,
      'The most to expect when the traffic is spread evenly: one a second and 5% of the rest, for each of the two functions of the API. Traffic that comes in bursts has fewer.'
    ),
    costLine('CloudWatch alarms', 2, 'alarms', 0.1),
  ],
  assumptions: [
    'Five million requests a month, about two a second: four million reads and one million new orders. No free tier is counted for these lines.',
    'With no requests at all, only the stored data and the two alarms are left, which is less than $5 a month here.',
    'Up to 10,000 people sign in each month, which Amazon Cognito gives for free. Each one after that costs $0.015.',
    'Answers add up to less than 100 GB, which AWS sends to the internet for free each month.',
    'Not listed: the queue, the emails and the storage of logs, which come to cents.',
    'On-demand prices in US dollars, before tax and before any discount you have.',
  ],
  optimizations: [
    'Turn tracing off for the function that reads, and on again when you look for a fault. Traces are about half of this bill.',
    'Write fewer log lines. Logs grow with every request, and they cost as much here as API Gateway does.',
    'Read with eventual consistency where a second-old answer is fine. It costs half.',
    'Let the event source mapping send only the changes you act on. A run that never starts costs nothing.',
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
