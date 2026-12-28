/**
 * The deep dive of "Global Data Tier with Cosmos DB + SQL": its services, its
 * Well-Architected assessment, how to build it and what it costs.
 *
 * Loaded only when somebody opens the design (see ../../index.js). What every
 * field means: docs/content/design-details.md.
 */
import terraformCode from './main.tf?raw';
import {
  AZURE_PRICES,
  HOURS,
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
    id: 'front-door',
    name: 'Azure Front Door',
    icon: icon('front-doors'),
    steps: [1, 5],
    summary:
      'The one address the world uses. It ends the TLS connection near the user and passes the request to the region that answers fastest.',
    settings: [
      'Standard tier, with plain HTTP sent on to HTTPS.',
      'Extra latency of 0 ms, so each user goes to the fastest region only. At 50 ms, which Terraform sets by itself, two regions close to each other would share every user.',
      'Asks both apps for /healthz every 30 seconds, and stops sending users to one that fails.',
      'Session affinity is on. A user can still move when the other region becomes the faster one, so your app must not count on staying put.',
      'There is no web application firewall here. Add one before you take traffic you do not trust.',
    ],
    docs: {
      label: 'How Front Door picks a region',
      url: `${LEARN}/frontdoor/routing-methods`,
    },
  },
  {
    id: 'app-service',
    name: 'Azure App Service',
    icon: icon('app-services'),
    steps: [1, 5],
    summary:
      'Runs the same application in both regions. Each copy talks to Cosmos DB in its own region, and to Azure SQL wherever the primary is.',
    settings: [
      'One P0v3 instance on Linux in each region. When one stops, the other region takes its users.',
      'Accepts requests from this Front Door only: the rule checks the Front Door address range and the ID in the X-Azure-FDID header.',
      'Joined to the virtual network of its region, so the databases answer it on private addresses.',
      'Signs in to both databases with its managed identity. Its settings hold names and no passwords.',
      'Deploying code is closed to every address you do not list.',
    ],
    docs: {
      label: 'Let in one Front Door only',
      url: `${LEARN}/app-service/overview-access-restrictions`,
    },
  },
  {
    id: 'virtual-network',
    name: 'Azure Virtual Network & NSGs',
    icon: icon('virtual-network'),
    steps: [4],
    summary:
      'A network in each region, with one subnet for the app and one for the private endpoints. The two networks are not connected to each other.',
    settings: [
      'The endpoint subnet lets in the app subnet of its own region and refuses everything else.',
      'Port 443 is for Cosmos DB in gateway mode. Ports from 1433 up are for Azure SQL, which hands a connection on to a higher port after the first hello.',
      'From the app subnet, the rest of the network is out of reach.',
      'Network policies for private endpoints are switched on, or the rules would skip them.',
    ],
    docs: {
      label: 'Network security groups',
      url: `${LEARN}/virtual-network/network-security-groups-overview`,
    },
  },
  {
    id: 'private-endpoint',
    name: 'Azure Private Endpoint',
    icon: icon('private-endpoint'),
    steps: [4],
    summary:
      'Gives every data service a private address inside each network, so that no query crosses the public internet.',
    settings: [
      'Three in each region: Cosmos DB, the SQL server of region 1 and the SQL server of region 2.',
      'The app in region 2 needs the endpoint to region 1, because that is where the SQL primary takes its writes.',
      'Each region has private DNS zones of its own. A zone can hold one address for a name, and here the same name has an address in both networks.',
      'Your connection strings do not change, before or after a failover.',
    ],
    docs: {
      label: 'Private endpoints and failover in Cosmos DB',
      url: `${LEARN}/cosmos-db/failover-considerations-for-private-endpoints`,
    },
  },
  {
    id: 'cosmos-db',
    name: 'Azure Cosmos DB',
    icon: icon('azure-cosmos-db'),
    steps: [2, 4],
    summary:
      'Holds documents and session state. Each region reads and writes its own copy, and Azure keeps the two in step.',
    settings: [
      'One account with two write regions, each spread over availability zones. Zones cost nothing extra with this setup.',
      'Session consistency: a user reads their own writes, as long as the app carries the session token with the request.',
      'When both regions change one item at the same time, the later write stays and the other is lost.',
      'Autoscale from 100 to 1,000 RU/s in each region.',
      'Account keys are off, and so is public network access.',
      'Restore to any moment in the last 7 days.',
    ],
    docs: {
      label: 'Multi-region writes in Azure Cosmos DB',
      url: `${LEARN}/cosmos-db/multi-region-writes`,
    },
  },
  {
    id: 'azure-sql',
    name: 'Azure SQL Database',
    icon: icon('sql-database'),
    steps: [3, 4, 5],
    summary:
      'Holds the relational data, such as payments. Region 1 has the primary, which takes every write, and region 2 has a copy you can read.',
    settings: [
      'General Purpose, 2 vCores and 32 GB in each region. The primary keeps copies in several availability zones, the secondary does not.',
      'Changes reach region 2 a moment later, so a read there can be slightly old.',
      'Public network access off, Entra-only sign-in, TLS 1.2 or newer.',
      'Restore to any moment in the last 7 days. Audit records of both servers go to your Log Analytics workspace.',
    ],
    docs: {
      label: 'Active geo-replication',
      url: `${LEARN}/azure-sql/database/active-geo-replication-overview`,
    },
  },
  {
    id: 'failover-group',
    name: 'Azure SQL failover group',
    icon: icon('sql-database'),
    steps: [3, 5],
    summary:
      'Gives the pair of databases two names that stay the same: one always leads to the primary, the other to the copy.',
    settings: [
      'Failover policy Manual: a person starts it, because the last writes can be lost when region 1 is gone.',
      'A planned failover, for a drill or a move, waits until both sides are equal and loses nothing.',
      'It typically takes less than 60 seconds. The names have a life of 30 seconds in DNS, so apps follow soon after.',
      'The name for reading does not move to the primary by itself. While the copy is down, those reads fail.',
    ],
    docs: {
      label: 'Failover groups in Azure SQL Database',
      url: `${LEARN}/azure-sql/database/failover-group-sql-db`,
    },
  },
];

const waf = azureAssessment('2026-12-28', [
  reliability(
    'RE:01',
    'reliability/simplify',
    'Keep the design simple',
    'partly',
    'Azure runs every service. But two databases that fail over in two different ways, in two regions, is a lot to learn and to test.'
  ),
  reliability(
    'RE:05',
    'reliability/redundancy',
    'Add redundancy',
    'partly',
    'Both regions serve users, and Cosmos DB and the SQL primary span zones. Each region has one app instance, and the SQL copy sits in one zone.'
  ),
  reliability(
    'RE:06',
    'reliability/scaling',
    'Scale in time',
    'partly',
    'Cosmos DB scales by itself up to its limit. You change the size of the apps and of Azure SQL yourself.'
  ),
  reliability(
    'RE:07',
    'reliability/self-preservation',
    'Heal by itself',
    'partly',
    'Front Door leaves out a region that fails, and Cosmos DB carries on without a failover. Azure SQL waits for a person, and retries are your application’s part.'
  ),
  reliability(
    'RE:09',
    'reliability/disaster-recovery',
    'Plan for losing the region',
    'partly',
    'Everything already runs in region 2, and one command moves the SQL primary there. The written plan and the first drill are yours.'
  ),
  reliability(
    'RE:10',
    'reliability/monitoring',
    'Watch its health',
    'partly',
    'Front Door and App Service check the health of each app. Nobody is told when a check fails or when the SQL copy falls behind.'
  ),
  security(
    'SE:04',
    'security/segmentation',
    'Separate the parts',
    'met',
    'Each region has its own network and resource group, a subnet for each job, and an identity for each app.'
  ),
  security(
    'SE:05',
    'security/identity-access',
    'Limit who can do what',
    'partly',
    'No passwords and no account keys. Both apps may read and write every item in Cosmos DB, and rules for people are set in your tenant.'
  ),
  security(
    'SE:06',
    'security/networking',
    'Control traffic both ways',
    'partly',
    'The databases answer two subnets only, and the apps answer one Front Door only. No web application firewall checks what a request holds.'
  ),
  security(
    'SE:07',
    'security/encryption',
    'Encrypt data',
    'met',
    'TLS on every hop, from the user to the databases. Azure encrypts both databases at rest.'
  ),
  security(
    'SE:08',
    'security/harden-resources',
    'Harden every part',
    'partly',
    'The databases have no public address, and FTP and publishing passwords are off. The apps still have a public name, which refuses all but Front Door.'
  ),
  security(
    'SE:09',
    'security/application-secrets',
    'Protect secrets',
    'met',
    'There is no secret to protect: the apps sign in to both databases with managed identities, and Cosmos DB refuses its own keys.'
  ),
  security(
    'SE:10',
    'security/monitor-threats',
    'Detect threats',
    'partly',
    'Who used Azure SQL and who changed the Cosmos DB account is recorded. Microsoft Defender for Cloud and alerts are not switched on here.'
  ),
  cost(
    'CO:02',
    'cost-optimization/cost-model',
    'Keep a cost model',
    'met',
    'Every part has a line and a price on this page, and what depends on your traffic is named.'
  ),
  cost(
    'CO:04',
    'cost-optimization/set-spending-guardrails',
    'Set spending guardrails',
    'partly',
    'Cosmos DB has a limit it cannot pass, and a budget emails you at 80% spent and at 100% forecast. The budget does not stop anything.'
  ),
  cost(
    'CO:05',
    'cost-optimization/get-best-rates',
    'Get the best rates',
    'open',
    'Prices here are pay-as-you-go. Reserved capacity for both databases is a commitment, so it is yours to make.'
  ),
  cost(
    'CO:08',
    'cost-optimization/optimize-environment-costs',
    'Spend less outside production',
    'open',
    'This is the production shape only. A test copy can live in one region, with one write region and no SQL copy.'
  ),
  cost(
    'CO:10',
    'cost-optimization/optimize-data-costs',
    'Spend less on data',
    'partly',
    'Cosmos DB uses the backup tier that has no charge. Every item is stored in both regions forever, because no end date is set on session data.'
  ),
  cost(
    'CO:12',
    'cost-optimization/optimize-scaling-costs',
    'Scale with the cost in mind',
    'partly',
    'Cosmos DB falls to a tenth of its limit in a quiet hour. The SQL cores and the app instances cost the same day and night.'
  ),
  operations(
    'OE:05',
    'operational-excellence/infrastructure-as-code-design',
    'Build it from code',
    'met',
    'Everything in the diagram is in one Terraform file, and both regions are built from the same lines.'
  ),
  operations(
    'OE:07',
    'operational-excellence/observability',
    'Monitor the whole of it',
    'open',
    'Audit records are kept, for security. Nothing collects what Front Door, the apps or the replication between regions are doing.'
  ),
  operations(
    'OE:10',
    'operational-excellence/enable-automation',
    'Automate the routine',
    'partly',
    'Copying, backups and the move to a healthy region run by themselves. Creating the database users and starting the SQL failover do not.'
  ),
  operations(
    'OE:11',
    'operational-excellence/safe-deployments',
    'Release in small steps',
    'open',
    'You can deploy one region before the other. But there is no staging slot and no second environment, so users meet new code first.'
  ),
  performance(
    'PE:03',
    'performance-efficiency/select-services',
    'Pick the right services',
    'met',
    'Data that must be fast near the user is in Cosmos DB, and data that must be exact is in Azure SQL. Both can grow in place.'
  ),
  performance(
    'PE:04',
    'performance-efficiency/monitoring',
    'Measure performance',
    'open',
    'Azure keeps its standard metrics, but nothing here compares them with a target or shows what a user waits for.'
  ),
  performance(
    'PE:05',
    'performance-efficiency/scale-partition',
    'Scale well',
    'partly',
    'Cosmos DB splits the data by user and scales in each region alone. Every SQL write goes to one database in one region.'
  ),
  performance(
    'PE:07',
    'performance-efficiency/optimize-code-infrastructure',
    'Hand work to the platform',
    'met',
    'TLS for visitors, the choice of region, copying data and backups are done by Azure, not by your code.'
  ),
  performance(
    'PE:08',
    'performance-efficiency/optimize-data-performance',
    'Tune how data is used',
    'partly',
    'Session data is kept together by user, which suits reads for one user. Every field is indexed, which writes pay for and you may not need.'
  ),
]);

const deploymentSteps = [
  'Save the file as main.tf and fill in its variables. It needs a Log Analytics workspace you already have. Put your own address in deploy_ip_ranges, so that you can deploy code later.',
  'Run terraform apply. It builds both regions, and makes the first copy of the SQL database in region 2.',
  'From a machine inside one of the two networks, or connected to it, sign in to the SQL primary as a member of the admin group. Create a user for each of the two apps (their names are in the output app_names) and give each only the roles it needs. The users reach region 2 with the data.',
  'Deploy your code to both apps. It has to answer 200 on /healthz, open Cosmos DB in gateway mode with COSMOS_PREFERRED_REGION first, write to SQL_WRITE_SERVER, and carry the Cosmos DB session token with each user.',
  'Open the address in the output front_door_host_name and check that the page loads. Then open the address of one app itself: it has to refuse you.',
  'Empty deploy_ip_ranges and apply again. If you want your own domain name, add it to Front Door and point DNS there.',
  'Hold the first drill. Run the command in the output failover_command, check that a payment still goes through, and then fail back by naming region 1’s server and resource group in the same command. Fail back before the next terraform apply, because the file says that region 1 is the primary.',
];

const costAnalysis = {
  region: 'East US 2 and Central US',
  checkedOn: '2026-12-28',
  source: AZURE_PRICES,
  lines: [
    costLine(
      'Azure SQL primary, General Purpose, 2 vCores, zone redundant',
      1,
      'month',
      501.529,
      'In East US 2, with the SQL license.'
    ),
    costLine('Azure SQL primary, storage', 32, 'GB', 0.23),
    costLine(
      'Azure SQL copy, General Purpose, 2 vCores',
      HOURS,
      'hours',
      0.36532,
      'In Central US, without copies in several zones.'
    ),
    costLine('SQL license for the copy, 2 vCores', 2 * HOURS, 'vCore hours', 0.099966),
    costLine('Azure SQL copy, storage', 32, 'GB', 0.138),
    costLine(
      'Cosmos DB throughput, 1,000 RU/s in each region',
      2 * 10 * HOURS,
      'hours of 100 RU/s',
      0.016,
      'The most it can cost. An hour is billed for the highest RU/s it reached, and a quiet one costs a tenth.'
    ),
    costLine(
      'Cosmos DB storage, 10 GB in each region',
      20,
      'GB',
      0.25,
      'At the price of Central US.'
    ),
    costLine('Front Door Standard, base price', 1, 'month', 35),
    costLine('Front Door requests, 2 million', 200, 'blocks of 10,000', 0.009),
    costLine('Front Door, data sent to visitors', 100, 'GB', 0.0825),
    costLine('App Service plan P0v3 on Linux, East US 2', HOURS, 'hours', 0.0775),
    costLine('App Service plan P0v3 on Linux, Central US', HOURS, 'hours', 0.085),
    costLine('Private endpoints, 3 in each region', 6 * HOURS, 'endpoint hours', 0.01),
    costLine('Private DNS zones, 2 in each region', 4, 'zones', 0.5),
  ],
  assumptions: [
    'A small example: 32 GB in Azure SQL, 10 GB in Cosmos DB, and 2 million requests and 100 GB a month to visitors in North America.',
    'Also not listed, because they depend on your traffic: data through the private endpoints, Cosmos DB writes copied between the regions, and audit records in your own workspace.',
    'Pay-as-you-go prices in US dollars, before tax and before any discount you have.',
  ],
  optimizations: [
    'If nobody reads the SQL copy, make it a standby replica. It then has no license cost, about $146 a month here.',
    'Reserve capacity for Azure SQL and Cosmos DB once their sizes have settled.',
    'Give session data an end date in Cosmos DB, so that old sessions are not stored twice forever.',
    'Run a test copy in one region, without the SQL copy and with one Cosmos DB write region.',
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
