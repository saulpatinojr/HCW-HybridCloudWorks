/**
 * The deep dive of "Container Orchestration": its services, its
 * Well-Architected assessment, how to build it and what it costs.
 *
 * Loaded only when somebody opens the design (see ../../index.js). What every
 * field means: docs/content/design-details.md.
 */
import terraformCode from './main.tf?raw';
import {
  AWS_PRICES,
  AWS_TERRAFORM_CHECKED,
  HOURS,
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
const ECS = `${DOCS}/AmazonECS/latest/developerguide`;
const icon = iconsOf('aws');

// The `steps` of a service are the numbers of "How it works" it takes part in.
const serviceDetails = [
  {
    id: 'ecr',
    name: 'Amazon ECR',
    icon: icon('ecr'),
    steps: [1],
    summary:
      'Keeps the images that your pipeline builds. The services run an image by its digest, so what you tested is what runs.',
    settings: [
      'One repository for each service. A tag can never be moved to another image.',
      'Every image is scanned when it arrives, for known faults in its operating system packages. Faults in your own packages need a scan in the pipeline or enhanced scanning.',
      'A scan only reports. It does not stop an image from being deployed.',
      'The newest 30 images are kept and older ones are deleted.',
      'Encrypted with the key that AWS manages for ECR.',
    ],
    docs: {
      label: 'Image scanning in Amazon ECR',
      url: `${DOCS}/AmazonECR/latest/userguide/image-scanning.html`,
    },
  },
  {
    id: 'ecs',
    name: 'Amazon ECS',
    icon: icon('ecs'),
    steps: [2],
    summary:
      'Keeps the number of tasks you asked for running. It starts a new one when a task stops, and replaces them one after another when you deploy.',
    settings: [
      'Two services, orders and stock, each with a task in both zones.',
      'A deployment starts new tasks before it stops old ones, so the number never drops below what you set.',
      'When new tasks do not start or stay unhealthy, ECS gives up and puts the last good version back.',
      'After a zone comes back, ECS spreads the tasks over both zones again.',
      'Container Insights is not switched on. ECS measures CPU and memory of each service for free, and scaling uses that.',
    ],
    docs: {
      label: 'How a failed deployment is found and rolled back',
      url: `${ECS}/deployment-circuit-breaker.html`,
    },
  },
  {
    id: 'fargate',
    name: 'AWS Fargate',
    icon: icon('fargate'),
    steps: [2, 3],
    summary:
      'Runs each task on capacity that AWS looks after. You have no server to patch, and no two tasks share a kernel or a network interface.',
    settings: [
      'Half a vCPU and 1 GB of memory for each task, on Arm. That costs about 20% less than x86, and your images have to be built for it.',
      'About half of that CPU is for the small proxy that Service Connect adds to each task.',
      'The application runs as user 10001 and cannot write to its own file system.',
      'Each task has a private address and no public one.',
      'AWS replaces tasks from time to time to update what is under them. ECS starts the new one first.',
    ],
    docs: {
      label: 'How AWS maintains Fargate tasks',
      url: `${ECS}/task-maintenance.html`,
    },
  },
  {
    id: 'task-roles',
    name: 'IAM roles for tasks',
    icon: icon('iam-role'),
    steps: [3],
    summary:
      'Say what a task may do. Each service has two: one that ECS uses to start the task, and one that your application acts with.',
    settings: [
      'The start role pulls the image of its own service, writes its own logs and reads its own secret. The application never has it.',
      'The task role may do nothing yet. You add what your application calls, such as one table or one queue.',
      'ECS hands the task credentials that expire and renews them, so there is no key to store.',
      'Only tasks of your own account can take these roles.',
    ],
    docs: {
      label: 'Task IAM role',
      url: `${ECS}/task-iam-roles.html`,
    },
  },
  {
    id: 'vpc-endpoints',
    name: 'VPC endpoints',
    icon: icon('vpc-endpoints'),
    steps: [1],
    summary:
      'Give the tasks a private way to the AWS services they need. The private subnets have no route to the internet at all.',
    settings: [
      'Two for images, one for logs, one for secrets and one for the settings of Service Connect, each in both zones.',
      'One more for Amazon S3, where ECR keeps the layers of the images. It is free, and it opens that bucket and no other.',
      'They cost $73 a month together. Two NAT gateways would cost about $66 and also let every task call out to the internet.',
      'If your application calls anything outside AWS, or an AWS service that is not in this list, you need another endpoint or a NAT gateway.',
    ],
    docs: {
      label: 'VPC endpoints for Amazon ECS',
      url: `${ECS}/vpc-endpoints.html`,
    },
  },
  {
    id: 'load-balancer',
    name: 'Application Load Balancer',
    icon: icon('application-load-balancer'),
    steps: [5],
    summary:
      'Takes the requests of your users over HTTPS and shares them between the orders tasks that are healthy. It is the only part with a public address.',
    settings: [
      'One port is open, 443. There is nothing on port 80.',
      'TLS 1.2 and 1.3 only, with a policy that also offers a key exchange made to withstand quantum computers.',
      'The certificate is one you already have in AWS Certificate Manager.',
      'It asks each task for its health page every 15 seconds and leaves out one that fails three times.',
      'From the load balancer to the task the traffic is plain HTTP inside your network.',
    ],
    docs: {
      label: 'Security policies of an Application Load Balancer',
      url: `${DOCS}/elasticloadbalancing/latest/application/describe-ssl-policies.html`,
    },
  },
  {
    id: 'cloud-map',
    name: 'AWS Cloud Map',
    icon: icon('cloud-map'),
    steps: [4],
    summary:
      'The list of names behind the services. The orders task calls http://stock:8080, and does not need to know which tasks answer.',
    settings: [
      'ECS Service Connect keeps the list up to date. AWS recommends it over plain DNS names, which can point to a task that is already gone.',
      'A small proxy in each task picks a stock task, tries again up to twice when a connection fails, and stays away for a while from one that keeps failing.',
      'It waits 15 seconds for an answer and then gives up.',
      'A task knows the names that were there when it started. That is why stock is deployed before orders.',
      'There is no charge for Service Connect or its names. The calls between tasks are not encrypted.',
    ],
    docs: {
      label: 'ECS Service Connect',
      url: `${ECS}/service-connect.html`,
    },
  },
  {
    id: 'auto-scaling',
    name: 'Application Auto Scaling',
    icon: icon('application-auto-scaling'),
    steps: [5],
    summary:
      'Changes the number of tasks to follow the work: quickly up when it gets busy, and slowly down when it is over.',
    settings: [
      'Between two and six tasks for each service. The upper end also limits the bill.',
      'Aims for 60% CPU and 75% memory in both services, and for 600 requests a minute for each orders task.',
      'It adds tasks when one of the measures is too high, and takes them away only when all of them are low.',
      'The targets are a start. Set them from a load test of your own.',
    ],
    docs: {
      label: 'Scaling an ECS service to a target',
      url: `${ECS}/service-autoscaling-targettracking.html`,
    },
  },
];

const waf = awsAssessment('2026-12-28', [
  ops(
    1,
    'Observe from several sides',
    'partly',
    'Each service has its logs in one place and free numbers for CPU, memory and requests. There are no traces from orders to stock.'
  ),
  ops(
    3,
    'Check each change',
    'partly',
    'The infrastructure is one Terraform file, and an image is deployed by a digest that never changes. The pipeline with its tests is yours to build.'
  ),
  ops(
    4,
    'Release in small steps',
    'partly',
    'New tasks replace old ones step by step, and a version that does not start is rolled back. One that starts and gives wrong answers is not.'
  ),
  ops(
    6,
    'Respond to events',
    'open',
    'Nobody is told when tasks keep failing or users get errors. The only email is about the budget.'
  ),
  sec(
    2,
    'Manage identities',
    'partly',
    'Tasks work with roles whose credentials expire, and secrets stay in AWS Secrets Manager. How your users sign in is left to your application.'
  ),
  sec(
    3,
    'Give few permissions',
    'met',
    'Each service has a role that can start only that service, and a role for the application that may do nothing until you add to it.'
  ),
  sec(
    4,
    'Detect security events',
    'open',
    'The logs of the applications are kept. Access logs of the load balancer and flow logs of the network are off, and no alarm looks at any of them.'
  ),
  sec(
    5,
    'Protect the network',
    'partly',
    'Tasks have no public address and no way out to the internet, and each group opens one port to one other. Nothing inspects the requests: AWS WAF is not in this design.'
  ),
  sec(
    6,
    'Protect compute',
    'partly',
    'There is no server to sign in to, containers run without root on a read-only file system, and images are scanned. An image with known faults can still be deployed.'
  ),
  sec(
    8,
    'Protect stored data',
    'met',
    'Images, logs and secrets are encrypted by default, and each can be read only by the role that needs it. The design keeps no other data.'
  ),
  sec(
    9,
    'Protect data in transit',
    'partly',
    'Users need TLS 1.2 or newer. From the load balancer to orders, and from orders to stock, the traffic is plain HTTP inside the network.'
  ),
  rel(
    2,
    'Plan the network',
    'met',
    'The load balancer and every VPC endpoint are in two zones, so no single path carries all of the traffic.'
  ),
  rel(
    5,
    'Withstand failures between parts',
    'partly',
    'The proxy tries a failed connection again and avoids a stock task that keeps failing. When all of stock is down, orders has to cope in its own code.'
  ),
  rel(
    6,
    'Monitor the parts',
    'partly',
    'Health checks and free numbers cover both services. No alarm reaches a person, and a request cannot be followed from one service to the next.'
  ),
  rel(
    7,
    'Follow the demand',
    'met',
    'Requests, CPU and memory add tasks up to the limit you set, and take them away again. A load test of your own shows if the targets fit.'
  ),
  rel(
    10,
    'Isolate faults',
    'met',
    'Each service has a task in both zones, and ECS evens them out again after a zone was lost.'
  ),
  rel(
    11,
    'Survive a failed part',
    'partly',
    'A failed task is taken out and replaced without anybody doing something. When a zone is lost, half of the tasks do all of the work until new ones have started.'
  ),
  rel(
    13,
    'Plan for a disaster',
    'open',
    'There is one region, and the images are only there. No recovery time is agreed.'
  ),
  perf(
    1,
    'Set performance targets',
    'open',
    'No target says how fast a page has to be. The numbers that scaling aims for are a guess until you have measured.'
  ),
  perf(
    2,
    'Choose compute',
    'partly',
    'Fargate suits services that change their size during the day. Half a vCPU and 1 GB are a start and not a measured size.'
  ),
  perf(
    4,
    'Choose the network',
    'partly',
    'The load balancer talks HTTP/2 with browsers, and tasks call each other directly. Users far from the region have no edge location closer to them.'
  ),
  perf(
    5,
    'Measure and improve',
    'partly',
    'CPU, memory and answer times are measured for each service. No load test is described, and there are no numbers for a single task.'
  ),
  costs(
    2,
    'Monitor the cost',
    'partly',
    'Every part carries a tag, and a budget emails you at 80% spent and at 100% forecast. Nothing works out what one order costs.'
  ),
  costs(
    4,
    'Plan for data transfer',
    'partly',
    'Image layers come through the free endpoint for S3. Calls from orders to stock can cross from one zone to the other, and that is billed.'
  ),
  costs(
    5,
    'Compare cost of services',
    'met',
    'Every line of the monthly cost is on this page with its price, and the VPC endpoints are compared with NAT gateways.'
  ),
  costs(
    6,
    'Pick the right size',
    'partly',
    'The number of tasks follows the work. The size of a task does not, and you pay for what it asks for and not for what it uses.'
  ),
  costs(
    7,
    'Use the best pricing model',
    'open',
    'Everything is on demand. The four tasks that always run would suit a Compute Savings Plan, and that is left to you.'
  ),
  costs(
    8,
    'Match supply to demand',
    'partly',
    'Tasks come and go with the work. Four tasks, the load balancer and the endpoints cost the same at night when nobody is there.'
  ),
  sus(
    2,
    'Provision only what is needed',
    'partly',
    'The services grow and shrink, but never below two tasks each, and no schedule stops a test copy at night.'
  ),
  sus(
    3,
    'Use resources well',
    'partly',
    'Arm processors do the work. How much of each task is really used has not been measured.'
  ),
]);

const deploymentSteps = [
  'Get a certificate for your domain in AWS Certificate Manager, in the region you will use, and wait until it says Issued.',
  'Save the file as main.tf and fill in its variables. Leave image_digests out. If your applications need a secret, create it in AWS Secrets Manager first and put its ARN in secret_arns.',
  'Run terraform apply. It builds the network, the load balancer, the repositories and the roles. No task runs yet.',
  'Build both images for Arm (linux/arm64) and push them to the addresses in the output repository_urls. Each has to listen on port 8080, answer 200 on /healthz, run as user 10001, and have wget in it for the health check.',
  'Put the two digests in image_digests and apply again. Terraform deploys stock first and then orders, which calls it at http://stock:8080.',
  'Point your domain at the output load_balancer_name, open the site, and check that a call from orders to stock works.',
  'Add a policy to each task role for what its application calls. A service that is not among the VPC endpoints needs one more endpoint.',
  'Stop one task of each service in the console and watch ECS replace it while the site keeps working. Then deploy an image that fails its health check and watch the old version stay.',
  'Before you remove it all, switch off deletion protection of the load balancer and empty the repositories. terraform destroy stops at both.',
];

const costAnalysis = {
  region: 'US East (N. Virginia)',
  checkedOn: '2026-12-28',
  source: AWS_PRICES,
  lines: [
    costLine(
      'Fargate CPU on Arm',
      4 * 0.5 * HOURS,
      'vCPU-hours',
      0.03238,
      'Four tasks with half a vCPU each, all month.'
    ),
    costLine('Fargate memory on Arm', 4 * HOURS, 'GB-hours', 0.00356, 'Four tasks with 1 GB each.'),
    costLine(
      'VPC endpoints, five in two zones',
      5 * 2 * HOURS,
      'hours',
      0.01,
      'The endpoint for Amazon S3 is free.'
    ),
    costLine('Data through the VPC endpoints', 10, 'GB', 0.01, 'The logs of both services.'),
    costLine('Application Load Balancer', HOURS, 'hours', 0.0225),
    costLine(
      'Load balancer capacity units',
      0.2 * HOURS,
      'LCU-hours',
      0.008,
      'Up to five new connections a second and 100 GB a month.'
    ),
    costLine(
      'Public IPv4 addresses',
      2 * HOURS,
      'hours',
      0.005,
      'The load balancer has one in each zone.'
    ),
    costLine('CloudWatch logs', 10, 'GB', 0.5),
    costLine(
      'CloudWatch alarms',
      10,
      'alarms',
      0.1,
      'Auto Scaling makes two for each of its five rules.'
    ),
    costLine('Images in Amazon ECR', 5, 'GB', 0.1),
  ],
  assumptions: [
    'Two services with two tasks each, all month. More tasks in busy hours cost about $0.02 an hour each.',
    'Users download up to 100 GB a month, which AWS sends to the internet for free.',
    'Not listed: calls from one zone to the other, the secrets, the certificate and your domain. No free tier is counted for the lines above.',
    'On-demand prices in US dollars, before tax and before any discount you have.',
  ],
  optimizations: [
    'Buy a Compute Savings Plan for the four tasks that always run, once you know their size. AWS gives up to 50% on Fargate for one or three years.',
    'Look at the real use of CPU and memory after two weeks, and make the tasks smaller. Leave a quarter of a vCPU for the proxy.',
    'Take the endpoint for Secrets Manager out when your applications have no secrets. That saves $14.60 a month.',
    'Share one network with its endpoints between several applications. The endpoints cost the same for ten services as for two.',
    'Use Fargate Spot for a test copy. It costs up to 70% less, and AWS can take the tasks away.',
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
