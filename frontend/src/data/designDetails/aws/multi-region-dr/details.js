/**
 * The deep dive of "Multi-Region DR": its services, its Well-Architected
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
    steps: [1, 5],
    summary:
      'Sends users to the primary region while it answers, and to the standby region when it does not. It moves users only. It does not promote the database.',
    settings: [
      'Asks the primary load balancer for /healthz over HTTPS every 30 seconds, and calls it down after 3 failures.',
      'Two failover records for your name: one for the primary region, one for the standby.',
      'A switch, hold_in_standby, keeps users in the standby region after a failover, even when the primary answers again.',
      'You change its records and checks through us-east-1, so while that region is down you may have to wait to use the switch.',
    ],
    docs: {
      label: 'Active-passive failover',
      url: `${DOCS}/Route53/latest/DeveloperGuide/dns-failover-types.html`,
    },
  },
  {
    id: 'application-load-balancer',
    name: 'Application Load Balancer (ALB)',
    icon: icon('application-load-balancer'),
    steps: [1, 4, 5],
    summary:
      'The way into each region. It ends the TLS connection of the user, opens a new one to a server, and leaves out servers that do not answer.',
    settings: [
      'Listens on 443 only, with TLS 1.2 or 1.3 and your certificate. Each region needs its own.',
      'Asks every server for /healthz every 15 seconds, and stops using one after 3 failures.',
      'It encrypts the traffic to the servers too, but it does not check their certificates.',
      'It has no web firewall and keeps no access logs here. The Global Load Balancing design shows both.',
    ],
    docs: {
      label: 'What is an Application Load Balancer?',
      url: `${DOCS}/elasticloadbalancing/latest/application/introduction.html`,
    },
  },
  {
    id: 'ec2-auto-scaling',
    name: 'Amazon EC2 Auto Scaling',
    icon: icon('ec2-auto-scaling'),
    steps: [1, 4, 5],
    summary:
      'Runs the servers of the application in both regions. The standby region has fewer of them, and gets more when users arrive.',
    settings: [
      'Two t4g.medium servers in the primary region and one in the standby. Both groups can grow to six.',
      'More servers start when the average CPU passes 50%. That takes some minutes, so the first users in the standby region can find it slow.',
      'A server that stops answering is replaced by itself.',
      'Each server talks to the database and the bucket of its own region, so no setting changes at a failover.',
      'The application has to work while the database is read-only. In the standby region that is how it starts.',
    ],
    docs: {
      label: 'Target tracking scaling policies',
      url: `${DOCS}/autoscaling/ec2/userguide/as-scaling-target-tracking.html`,
    },
  },
  {
    id: 'aurora',
    name: 'Amazon Aurora Global Database',
    icon: icon('aurora'),
    steps: [1, 2, 5],
    summary:
      'One database with a cluster in each region. The primary takes every write, and the standby follows it and can only be read until a person promotes it.',
    settings: [
      'Aurora PostgreSQL 17.7 in both regions.',
      'Primary: one db.r6g.large. A global database needs a memory-optimized class, and this is one of the smallest.',
      'Standby: one Aurora Serverless v2 instance that waits at 1 capacity unit and can grow to 16. AWS advises at least 8 for a primary, so raise the minimum when you promote it.',
      'One instance in each region is enough for an example. Add a second one in another zone before people depend on it.',
      'The servers sign in with their role, so no database password is kept on them.',
      'Backups of the last 7 days, encryption with a key of your own, and protection against deletion.',
    ],
    docs: {
      label: 'Switchover or failover in Aurora Global Database',
      url: `${DOCS}/AmazonRDS/latest/AuroraUserGuide/aurora-global-database-disaster-recovery.html`,
    },
  },
  {
    id: 's3-replication',
    name: 'Amazon S3 Cross-Region Replication',
    icon: icon('s3'),
    steps: [3],
    summary:
      'Copies every new file from the bucket in the primary region to the one in the standby region, a little later than it was written.',
    settings: [
      'Files that were there before the rule are not copied. S3 Batch Replication can do those.',
      'It goes one way. Files written in the standby region after a failover have to be copied back by you.',
      'S3 promises no time for a copy. Replication Time Control adds one, 15 minutes for 99.9% of the files, and costs extra.',
      'Files encrypted with a KMS key need a setting of their own in the rule. It is on.',
      'Old versions are kept for 30 days in both buckets, so a deleted or overwritten file can be brought back.',
    ],
    docs: {
      label: 'What does Amazon S3 replicate?',
      url: `${DOCS}/AmazonS3/latest/userguide/replication-what-is-isnot-replicated.html`,
    },
  },
  {
    id: 'vpc',
    name: 'Amazon VPC',
    icon: icon('vpc'),
    steps: [1, 4],
    summary:
      'A network of its own in each region, with the same three layers. The two networks are not connected, because the services copy the data between them.',
    settings: [
      'Public subnets for the load balancer, private ones for the servers, and private ones for the database, in two Availability Zones.',
      'Each layer accepts only the one before it: 443 to the servers, 5432 to the database.',
      'The servers cannot reach the internet. They reach the bucket through a gateway endpoint, which has no hourly price.',
      'Flow logs are not switched on here.',
    ],
    docs: {
      label: 'Security groups',
      url: `${DOCS}/vpc/latest/userguide/vpc-security-groups.html`,
    },
  },
  {
    id: 'kms',
    name: 'AWS Key Management Service (KMS)',
    icon: icon('key-management-service'),
    steps: [2, 3],
    summary:
      'Holds a key in each region for its database and its files. The standby region can open its copies when the primary region is gone.',
    settings: [
      'Two separate keys, one in each region. AWS replaces what is inside them every year.',
      'The servers of a region may use only the key of that region, and only through S3.',
      'A key that somebody deletes waits for 30 days first, and until then you can stop it.',
    ],
    docs: {
      label: 'Rotate AWS KMS keys',
      url: `${DOCS}/kms/latest/developerguide/rotate-keys.html`,
    },
  },
  {
    id: 'cloudwatch',
    name: 'Amazon CloudWatch',
    icon: icon('cloudwatch'),
    steps: [2, 5],
    summary:
      'Emails the person who decides about a failover. Its two alarms live in the standby region, so they still work when the primary region does not.',
    settings: [
      'One alarm for a database copy that is more than 5 seconds behind for 5 minutes. It also goes off when the measurements stop, and it stays on while the standby is the primary, because nothing is copied to it then.',
      'One alarm for users in the standby region: more than 100 requests in 5 minutes.',
      'The emails go through Amazon SNS. They start only after that person has confirmed the address.',
      'An email does not wake anybody at night. Add your on-call tool to the same topic.',
    ],
    docs: {
      label: 'Using Amazon CloudWatch alarms',
      url: `${DOCS}/AmazonCloudWatch/latest/monitoring/CloudWatch_Alarms.html`,
    },
  },
];

const waf = awsAssessment('2026-12-28', [
  ops(
    1,
    'See how it is doing',
    'partly',
    'The database copy, the load balancers and the servers are measured by AWS. Nothing measures what your users do in the application.'
  ),
  ops(
    2,
    'Turn signals into alerts',
    'partly',
    'Two alarms email one person: the copy is late, or users arrive in the standby region. There is no dashboard and no alarm for anything smaller.'
  ),
  ops(
    3,
    'Build and test changes safely',
    'partly',
    'Both regions come from the same lines in one Terraform file. A pipeline that builds and tests the image is yours to add.'
  ),
  ops(
    5,
    'Write down what to do',
    'partly',
    'The commands for a failover and a drill are ready, and the order is on this page. Who runs them, and when, is not decided.'
  ),
  ops(
    6,
    'React to problems',
    'partly',
    'Broken servers are replaced and users are moved without anybody. The promotion needs a person, and nothing calls a second one.'
  ),
  sec(
    2,
    'Give everything an identity',
    'partly',
    'The servers use a role for the files and for the database, so they keep no password. The administrator’s first password passes through Terraform.'
  ),
  sec(
    3,
    'Limit who can do what',
    'partly',
    'The servers of a region can use the bucket, the key and the database of that region only. Rights for people are left to you.'
  ),
  sec(
    4,
    'Notice an attack',
    'open',
    'The database keeps a log of its errors, and that is all. Network flows, visits and actions in the account are not collected here.'
  ),
  sec(
    5,
    'Protect the network',
    'partly',
    'Three layers that accept only the one before them, and servers with no way out. There is no web firewall in front.'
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
    'met',
    'The database and the files use a key of your own in each region, replaced every year, and the disks of the servers are encrypted.'
  ),
  sec(
    9,
    'Encrypt data on the way',
    'partly',
    'TLS runs on every hop, to the database too. The load balancer does not check the certificates of the servers.'
  ),
  rel(
    1,
    'Know your limits',
    'open',
    'The standby region must be allowed to run the full size. Nothing here checks the limits of your account there.'
  ),
  rel(
    2,
    'Plan the network',
    'met',
    'A public way in for each region, two zones in both, and address ranges that do not overlap.'
  ),
  rel(
    6,
    'Monitor every part',
    'partly',
    'Health checks act on servers and on the region, and an alarm follows the database copy. Copies of files are not watched.'
  ),
  rel(
    7,
    'Follow the demand',
    'partly',
    'Servers and the standby database grow with the load. The primary database has a fixed size, and nothing is load tested.'
  ),
  rel(
    8,
    'Change without breaking',
    'partly',
    'Servers are never changed in place, and a failed rollout goes back. Database upgrades are done by hand, and no tests are included.'
  ),
  rel(
    9,
    'Back up the data',
    'partly',
    'The database keeps 7 days and the files 30 days of old versions, both encrypted. Nobody has practiced a restore.'
  ),
  rel(
    10,
    'Keep failures small',
    'partly',
    'The regions do not depend on each other, and the servers use two zones. The primary database is a single instance in one zone.'
  ),
  rel(
    11,
    'Survive a failed part',
    'partly',
    'Users are moved by themselves. Writing needs a person, and the standby region must first grow to carry everybody.'
  ),
  rel(
    12,
    'Test the failure',
    'open',
    'A command for a drill is included, and nothing runs it for you. Until you have done it, you do not know your times.'
  ),
  rel(
    13,
    'Plan for disaster',
    'partly',
    'A warm standby with the data already there, built from the same file. How long and how much you can lose is yours to set and to test.'
  ),
  perf(
    2,
    'Pick the right servers',
    'partly',
    'Small Graviton servers that scale with the load. The size is a starting point and was not measured with your application.'
  ),
  perf(
    3,
    'Pick the right data store',
    'partly',
    'Tables are in Aurora and files are in S3, and slow queries show in Performance Insights on the primary. The size of the database is one of the smallest, not a measured one.'
  ),
  perf(
    5,
    'Keep measuring speed',
    'open',
    'No target, no load test and no measurement of what a user waits for, on a normal day or after a failover.'
  ),
  costs(
    1,
    'Plan the spending',
    'partly',
    'A budget emails you at 80% spent and at 100% forecast. What an hour without the system costs you, which decides the standby’s size, is not set.'
  ),
  costs(
    3,
    'Clean up what is unused',
    'partly',
    'Old versions of files are deleted after 30 days and backups after 7. Nothing looks for servers that do too little.'
  ),
  costs(
    4,
    'Plan for data transfer',
    'met',
    'The traffic between the regions and out to users is in the cost on this page. S3 is reached through an endpoint without a fee, and there is no NAT gateway.'
  ),
  costs(
    6,
    'Pick the right size',
    'partly',
    'The standby is small on purpose, and each part has its price on this page. The sizes were not measured with your application.'
  ),
  costs(
    7,
    'Use the best price model',
    'open',
    'Everything is on demand. The primary database runs all year, so a reservation would suit it, and that is a commitment you make.'
  ),
  costs(
    8,
    'Match supply to demand',
    'partly',
    'Servers and the standby database follow the load. The primary database does not, and nothing limits what one user can ask for.'
  ),
  sus(
    2,
    'Run only what you need',
    'partly',
    'The standby waits at a small size in place of a full copy. It still runs all day for something you hope never comes.'
  ),
  sus(
    3,
    'Use efficient hardware',
    'partly',
    'The servers and the primary database are Graviton, which uses less energy than comparable servers, says AWS. How full they run is not measured.'
  ),
  sus(
    4,
    'Keep only useful data',
    'partly',
    'Old versions and backups are deleted on time. All files are copied, also the ones you could make again.'
  ),
]);

const deploymentSteps = [
  'Request a certificate for your domain name in AWS Certificate Manager, once in each region, and wait until both say Issued.',
  'Build a machine image for arm64 with your application in it, and copy it to the standby region. It has to serve HTTPS, answer /healthz while the database is read-only, and read its settings from /etc/app.env.',
  'Choose where Terraform keeps its state file: a bucket in the standby region, never in the primary one. The file holds the first database password, so few people should be able to read it.',
  'Save the file as main.tf, fill in its variables and run terraform apply. Use a test name such as test.example.com first.',
  'Confirm the email that Amazon SNS sends to alert_email. Then check in the standby region that both alarms say OK.',
  'Make the user of the application. Open AWS CloudShell in the primary region, create a VPC environment with a subnet called dr-primary-app and the security group dr-servers, and connect with psql as dbadmin. Then run CREATE USER app_user; and GRANT rds_iam TO app_user; and give that user the rights it needs.',
  'Change the password of dbadmin, so that the one in the state file no longer works.',
  'Practice before you depend on it. Run the command in the output practice_command, which swaps the two databases and loses nothing. Set hold_in_standby to true and apply, which moves the users. Write down how long each part takes, then go back the same way with the regions swapped. A real failover also needs time to notice the problem and to decide.',
  'On the bad day, a person decides. A failover can lose the last writes, so first make sure that the region is really gone. Then run the command in the output failover_command.',
  'Right after it, in the console of the standby region, raise the minimum number of servers to your normal number and the minimum capacity of the database to 8 or more.',
  'Run the command in the output hold_command as soon as Route 53 accepts changes. Without it, users go back to the old primary when that region answers again, and the old primary no longer has the newest data.',
  'When the region is back, set the same values in the variables so that the file agrees. Copy the files that were written in the standby region back, swap the databases with a switchover, and set hold_in_standby to false.',
];

const costAnalysis = {
  region: 'US East (N. Virginia)',
  checkedOn: '2026-12-28',
  source: AWS_PRICES,
  lines: [
    costLine(
      'Primary database, 1 db.r6g.large',
      HOURS,
      'hours',
      0.26,
      'One instance. A second one in another zone costs the same again.'
    ),
    costLine(
      'Standby database, waiting at 1 capacity unit',
      HOURS,
      'ACU hours',
      0.12,
      'After a promotion it needs 8 or more, which is eight times this line.'
    ),
    costLine('Database storage, 50 GB in each region', 100, 'GB', 0.1),
    costLine('Database reads and writes to storage', 40, 'million', 0.2),
    costLine('Writes copied to the standby region', 20, 'million', 0.2),
    costLine('Servers, 2 in the primary region and 1 waiting', 3 * HOURS, 'server hours', 0.0336),
    costLine('Server disks, 3 gp3 of 20 GB', 60, 'GB', 0.08),
    costLine('Two load balancers', 2 * HOURS, 'hours', 0.0225),
    costLine('Load balancer capacity', 200, 'LCU hours', 0.008, 'One for each GB sent to users.'),
    costLine('Public addresses, 2 for each load balancer', 4 * HOURS, 'address hours', 0.005),
    costLine('Traffic out to users', 200, 'GB', 0.09),
    costLine('Files, 100 GB in each region', 200, 'GB', 0.023),
    costLine(
      'Data copied between the regions',
      63,
      'GB',
      0.02,
      '55 GB from the database, 8 GB of files.'
    ),
    costLine('KMS keys', 2, 'keys', 1),
    costLine(
      'Route 53 health checks',
      1,
      'month',
      2,
      'One over HTTPS and the calculated one that holds the switch.'
    ),
  ],
  assumptions: [
    'A small application: two servers day and night, a database of 50 GB with 20 million writes a month, and 200 GB sent to users.',
    'A normal month, with no failover and no drill. After a failover the standby region grows and costs more.',
    'US West (Oregon), the standby region, had the same prices for these lines on that day.',
    'Under a dollar each, so not listed: the two alarms, requests to S3, database logs, and the hosted zone you already have. KMS adds $1 a month for each key after its first and second yearly change.',
    'On-demand prices in US dollars, before tax and before any free allowance or discount you have.',
  ],
  optimizations: [
    'Reserve the primary database and buy a Savings Plan for the servers once the sizes have settled.',
    'When minutes or hours without the system are fine, keep only the database and the files in the standby region, and build the servers when you need them. You then depend on being able to build on that day.',
    'Copy only the files you cannot make again.',
    'In a test copy, build it for a day, practice the failover, and remove it again. Turn off the deletion protection first.',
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
