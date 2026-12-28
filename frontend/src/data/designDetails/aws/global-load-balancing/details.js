/**
 * The deep dive of "Global Load Balancing": its services, its Well-Architected
 * assessment, how to build it and what it costs.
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
const icon = iconsOf('aws');

// The `steps` of a service are the numbers of "How it works" it takes part in.
const serviceDetails = [
  {
    id: 'route-53',
    name: 'Amazon Route 53',
    icon: icon('route-53'),
    steps: [1],
    summary:
      'Turns your domain name into the two addresses of the accelerator. It takes no part in the failover, because those addresses never change.',
    settings: [
      'One alias record of type A that points at the accelerator. AWS does not charge for the lookups of such a record.',
      'It goes into a hosted zone you already have.',
    ],
    docs: {
      label: 'Routing traffic to a Global Accelerator accelerator',
      url: `${DOCS}/Route53/latest/DeveloperGuide/routing-to-global-accelerator.html`,
    },
  },
  {
    id: 'global-accelerator',
    name: 'AWS Global Accelerator',
    icon: icon('global-accelerator'),
    steps: [2, 3, 5],
    summary:
      'The front door for the whole world. It takes the connection in close to the user, carries it over the AWS network, and picks a region that is healthy.',
    settings: [
      'Two fixed IPv4 addresses, announced from many places at once.',
      'Listens on port 443 only, for TCP. It passes the encrypted traffic on without reading it.',
      'Both regions take traffic, with the traffic dial at 100%. A user goes to the nearest one that is healthy.',
      'The address of the user is kept, so the firewall and the logs see the real one.',
      'Open connections are not moved when a region fails. The user’s next connection goes to the other region.',
    ],
    docs: {
      label: 'Failover for unhealthy endpoints',
      url: `${DOCS}/global-accelerator/latest/dg/about-endpoints-endpoint-weights.unhealthy-endpoints.html`,
    },
  },
  {
    id: 'waf',
    name: 'AWS WAF',
    icon: icon('waf'),
    steps: [4],
    summary:
      'Checks every request before the load balancer passes it on. Each region has its own copy of the same rules.',
    settings: [
      'At most 2,000 requests in 5 minutes from one address.',
      'Three rule groups that AWS keeps up to date: addresses with a bad reputation, known bad inputs, and the core rule set.',
      'A request that matches is blocked, not only counted.',
      'Only blocked requests are logged, without their cookies and their authorization header.',
    ],
    docs: {
      label: 'AWS managed rule groups',
      url: `${DOCS}/waf/latest/developerguide/aws-managed-rule-groups-list.html`,
    },
  },
  {
    id: 'application-load-balancer',
    name: 'Application Load Balancer (ALB)',
    icon: icon('application-load-balancer'),
    steps: [2, 4, 5],
    summary:
      'One in each region. It ends the TLS connection of the user, opens a new one to a server, and its health checks tell the accelerator how the region is doing.',
    settings: [
      'It is an internal load balancer with no public address, so the accelerator is the only way in.',
      'Asks every server for /healthz over HTTPS every 10 seconds, and stops using one after 2 failures.',
      'TLS 1.2 or 1.3 only, with your certificate from AWS Certificate Manager. Each region needs its own.',
      'It encrypts the traffic to the servers too, but it does not check their certificates.',
      'Spread over two Availability Zones, and protected against deletion.',
    ],
    docs: {
      label: 'Health checks for Application Load Balancer target groups',
      url: `${DOCS}/elasticloadbalancing/latest/application/target-group-health-checks.html`,
    },
  },
  {
    id: 'vpc',
    name: 'Amazon VPC',
    icon: icon('vpc'),
    steps: [3, 4],
    summary:
      'A private network in each region. The load balancer and the servers sit in private subnets, and nothing in them has a public address.',
    settings: [
      'Two private subnets in each region, one in each Availability Zone.',
      'The load balancer accepts port 443. The servers accept 443 from the load balancer and nothing else.',
      'An internet gateway is attached because the accelerator requires one, but no route leads to it.',
      'The servers cannot reach the internet. Give them VPC endpoints for the AWS services your application calls.',
      'Flow logs go to the log bucket of the region, for 30 days.',
    ],
    docs: {
      label: 'Secure VPC connections in AWS Global Accelerator',
      url: `${DOCS}/global-accelerator/latest/dg/secure-vpc-connections.html`,
    },
  },
  {
    id: 'ec2-auto-scaling',
    name: 'Amazon EC2 Auto Scaling',
    icon: icon('ec2-auto-scaling'),
    steps: [4, 5],
    summary:
      'Keeps the servers of each region running. It replaces one that stops answering, and adds more when they get busy.',
    settings: [
      'Two t4g.medium servers in each region, one in each zone, growing to six when the average CPU passes 50%.',
      'A server that fails the health check of the load balancer is replaced by itself.',
      'A new machine image rolls out a few servers at a time, and the old one comes back when that fails.',
      'Nobody can sign in to a server. A change means a new image.',
      'After a region fails, the other one carries all users with the servers it has until the new ones are up.',
    ],
    docs: {
      label: 'What is Amazon EC2 Auto Scaling?',
      url: `${DOCS}/autoscaling/ec2/userguide/what-is-amazon-ec2-auto-scaling.html`,
    },
  },
];

const waf = awsAssessment('2026-12-28', [
  ops(
    1,
    'See how it is doing',
    'partly',
    'The load balancers, the firewall and the network keep logs and measurements. Nothing measures what your users do in the application.'
  ),
  ops(
    2,
    'Turn signals into alerts',
    'open',
    'A region can fail and recover without anybody hearing of it. There is no alarm and no dashboard here.'
  ),
  ops(
    3,
    'Build and test changes safely',
    'partly',
    'Both regions come from one Terraform file. A pipeline that builds and tests the image is yours to add.'
  ),
  ops(
    4,
    'Release in small steps',
    'partly',
    'Servers are replaced a few at a time, with a way back, and you can update one region first. No test copy is included.'
  ),
  ops(
    6,
    'React to problems',
    'partly',
    'A broken server is replaced and a broken region gets no new users, both by themselves. Nobody is told.'
  ),
  sec(
    3,
    'Limit who can do what',
    'partly',
    'The servers have no rights in AWS at all, and the log buckets are closed to the public. Rights for people are left to you.'
  ),
  sec(
    4,
    'Notice an attack',
    'partly',
    'Blocked requests, visits and network flows are kept for 30 days in each region. Nothing reads them or raises an alarm.'
  ),
  sec(
    5,
    'Protect the network',
    'met',
    'The only way in is the accelerator, then the firewall, then the load balancer, and the servers have no way out.'
  ),
  sec(
    6,
    'Protect the servers',
    'partly',
    'No sign-in, only the newer metadata service, and changes come as a new image. Looking for weak spots in that image is not set up.'
  ),
  sec(
    8,
    'Encrypt stored data',
    'partly',
    'Disks and logs are encrypted with keys that AWS manages. There is no key of your own whose use you can limit or withdraw.'
  ),
  sec(
    9,
    'Encrypt data on the way',
    'partly',
    'TLS runs from the user to the load balancer and again to the server. The load balancer does not check the server’s certificate.'
  ),
  rel(
    1,
    'Know your limits',
    'open',
    'One region must be allowed to run the servers of both. Nothing here checks the limits of your account for that.'
  ),
  rel(
    2,
    'Plan the network',
    'met',
    'Two fixed addresses in front, two regions with two zones each, and address ranges that do not overlap.'
  ),
  rel(
    5,
    'Limit the harm of overload',
    'partly',
    'The firewall limits what one address can send. Retries, timeouts and doing less under load are your application’s part.'
  ),
  rel(
    6,
    'Monitor every part',
    'partly',
    'Each server and each region has a health check that acts on its result. No alarm and no tracing are set up.'
  ),
  rel(
    7,
    'Follow the demand',
    'partly',
    'Each region adds servers on CPU, up to six. How many you need is for a load test to say.'
  ),
  rel(
    8,
    'Change without breaking',
    'partly',
    'Servers are never changed in place, and a failed rollout goes back. Tests that run before it are not included.'
  ),
  rel(
    10,
    'Keep failures small',
    'met',
    'The two regions share nothing but the accelerator and the domain name, and each one is spread over two zones.'
  ),
  rel(
    11,
    'Survive a failed part',
    'partly',
    'Servers and regions fail over by themselves. The region that is left has to add servers before it can carry everybody at full speed.'
  ),
  rel(
    12,
    'Test the failure',
    'open',
    'The steps on this page describe a first drill. Nothing repeats it for you.'
  ),
  rel(
    13,
    'Plan for disaster',
    'partly',
    'A second region is always serving. Targets for the time and the data you can lose are not set, and your data is outside this design.'
  ),
  perf(
    2,
    'Pick the right servers',
    'partly',
    'Small Graviton servers that scale with the load. The size is a starting point and was not measured with your application.'
  ),
  perf(
    4,
    'Shorten the way',
    'met',
    'Traffic joins the AWS network close to the user and goes to the nearest healthy region.'
  ),
  perf(
    5,
    'Keep measuring speed',
    'open',
    'No target, no load test and no measurement of what a user waits for.'
  ),
  costs(
    1,
    'Plan the spending',
    'partly',
    'A budget emails you at 80% spent and at 100% forecast. Cost targets for each user or request are not set.'
  ),
  costs(
    3,
    'Clean up what is unused',
    'partly',
    'Logs are deleted after 30 days. Nothing looks for servers that do too little.'
  ),
  costs(
    4,
    'Plan for data transfer',
    'met',
    'Both prices for each GB, the normal one and the one of the accelerator, are in the cost on this page. Nothing is copied between the regions.'
  ),
  costs(
    6,
    'Pick the right size',
    'partly',
    'Every part has its price on this page, and the number of servers follows the CPU. The size of one server is a guess until you measure.'
  ),
  costs(
    7,
    'Use the best price model',
    'open',
    'Everything is on demand. The two servers that always run in each region would suit a Savings Plan, which is a commitment you make.'
  ),
  costs(
    8,
    'Match supply to demand',
    'partly',
    'Servers come and go with the load, and one address cannot send without limit. How your demand moves over a day is not studied.'
  ),
  sus(
    2,
    'Run only what you need',
    'partly',
    'The groups shrink to two servers when it is quiet. Two regions still run day and night, whatever the traffic.'
  ),
  sus(
    3,
    'Use efficient hardware',
    'partly',
    'The servers are Graviton, which uses less energy than comparable servers, says AWS. How full they run is not measured against a target.'
  ),
  sus(
    4,
    'Keep only useful data',
    'met',
    'The only data here is logs. They are compressed, limited to what is useful, and deleted after 30 days.'
  ),
]);

const deploymentSteps = [
  'Request a certificate for your domain name in AWS Certificate Manager, once in each region, and wait until both say Issued.',
  'Build a machine image for arm64 with your application in it, and copy it to the second region. It has to serve HTTPS, answer /healthz, and hold everything it needs, because the servers cannot reach the internet.',
  'Make sure that the application keeps no sessions on a server, and that its data can be reached from both regions. This design holds no data of its own.',
  'Save the file as main.tf and fill in its variables. Use a test name such as test.example.com first. Terraform stops when the name already has a record.',
  'Run terraform apply. Then look at both target groups in the console: every server should be healthy.',
  'Open the name in a browser. Then add a script tag to the address and check that the request is refused with a 403.',
  'Practice losing a region. In the first region, set the minimum and the desired number of servers to 0, keep opening the page, and write down how long it takes until the second region answers. Then run terraform apply to put the servers back.',
  'Change domain_name to the real name when you are happy with that time.',
  'For each new version, change the image of one region, apply, watch it for a while, and only then change the other.',
];

const costAnalysis = {
  region: 'US East (N. Virginia)',
  checkedOn: '2026-12-28',
  source: AWS_PRICES,
  lines: [
    costLine('Global Accelerator, always on', HOURS, 'hours', 0.025),
    costLine('Its two public addresses', 2 * HOURS, 'address hours', 0.005),
    costLine(
      'Traffic through the accelerator',
      500,
      'GB',
      0.015,
      'The price from the United States to users in North America and Europe. Other places cost more.'
    ),
    costLine('Traffic out to users', 500, 'GB', 0.09, 'Paid on top of the line above.'),
    costLine('Two load balancers', 2 * HOURS, 'hours', 0.0225),
    costLine('Load balancer capacity', 500, 'LCU hours', 0.008, 'One for each GB sent to users.'),
    costLine(
      'AWS WAF, on two load balancers',
      2 * HOURS,
      'hours',
      0.01,
      'The price from February 1, 2027. Until then it is $5 for each web ACL and $1 for each rule, which is $3.40 more here.'
    ),
    costLine('AWS WAF requests', 10, 'million', 0.6),
    costLine('Servers, 4 t4g.medium', 4 * HOURS, 'server hours', 0.0336),
    costLine('Server disks, 4 gp3 of 20 GB', 80, 'GB', 0.08),
    costLine('Logs delivered to S3', 10, 'GB', 0.25),
  ],
  assumptions: [
    'A small site: two servers day and night in each region, 10 million requests and 500 GB sent to users a month.',
    'Users in the United States, Canada and Europe.',
    'US West (Oregon), the second region, had the same prices for these lines on that day.',
    'Under a dollar each, so not listed: keeping the logs in S3 for 30 days, and the hosted zone you already have.',
    'On-demand prices in US dollars, before tax and before any free allowance or discount you have.',
  ],
  optimizations: [
    'Buy a Savings Plan for the four servers that always run, once the size has settled.',
    'Serve pictures and downloads through Amazon CloudFront, so that less traffic goes through the accelerator.',
    'Use latency records in Route 53 in place of the accelerator when a slower failover is fine. The load balancers then have to be public.',
    'In a test copy, build it for a day, practice the failover, and remove it again. Turn off the deletion protection of the load balancers first.',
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
