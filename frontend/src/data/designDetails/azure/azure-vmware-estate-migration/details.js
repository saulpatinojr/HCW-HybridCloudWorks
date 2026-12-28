/**
 * The deep dive of "Azure VMware Estate Migration": its services, its
 * Well-Architected assessment, how to build it and what it costs.
 *
 * The Terraform builds the place the servers move to. The move itself is done
 * in Azure Catalyst, and the page says so.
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

// The estate the monthly cost is worked out for.
const SERVERS = 20;

// The `steps` of a service are the numbers of "How it works" it takes part in.
const serviceDetails = [
  {
    id: 'azure-catalyst',
    name: 'Azure Catalyst (formerly Azure Migrate)',
    icon: icon('azure-migrate'),
    steps: [1, 2, 3, 4],
    summary:
      'Finds your servers, suggests a size for each one, and copies them to Azure while they keep running. You work with it in the Azure portal; the Terraform here does not touch it.',
    settings: [
      'For VMware, one appliance in vCenter finds the servers and copies them. Nothing is installed in the servers themselves.',
      'For Hyper-V, an appliance finds the servers, and a provider you install on each Hyper-V host copies them.',
      'The appliance looks at TCP connections every five minutes. That shows which servers have to move together.',
      'Sizes come from measured use at the 95th percentile, not from what each server was given.',
      'Using the tool to move a server is free for its first 180 days. You pay for the storage and the test servers.',
    ],
    docs: {
      label: 'What is Azure Catalyst?',
      url: `${LEARN}/migrate/migrate-services-overview`,
    },
  },
  {
    id: 'virtual-network',
    name: 'Azure Virtual Network & NSGs',
    icon: icon('virtual-network'),
    steps: [3, 4],
    summary:
      'Two networks that know nothing of each other: a closed one for tests, and the one your servers end up in.',
    settings: [
      'Test network: servers in it reach each other and nothing else, so a copy cannot write to the real database.',
      'Production network: one subnet for applications, one for databases, each with its own rule list.',
      'Applications take 443 from the ranges you name. Databases take one port, from the application subnet only.',
      'A NAT gateway gives the production servers a way out for updates and agents. Nothing can come in through it.',
      'The link to your own network is not part of this design. Join the production network to your VPN, ExpressRoute or hub.',
    ],
    docs: {
      label: 'Network security groups',
      url: `${LEARN}/virtual-network/network-security-groups-overview`,
    },
  },
  {
    id: 'virtual-machines',
    name: 'Azure Virtual Machines',
    icon: icon('virtual-machine'),
    steps: [3, 4],
    summary:
      'Where your servers run after the move. Azure Catalyst makes them from the copied disks, with the same system and the same software as before.',
    settings: [
      'They are not in the Terraform, so a later apply neither changes nor deletes them.',
      'You choose the size, the availability zone and the disk type of each one when you start copying it.',
      'The cost on this page is for 20 of them at Standard_D2s_v5, with a 128 GB Standard SSD each.',
    ],
    docs: {
      label: 'Migrate VMware VMs to Azure (agentless)',
      url: `${LEARN}/migrate/tutorial-migrate-vmware`,
    },
  },
  {
    id: 'private-dns',
    name: 'Azure Private DNS',
    icon: icon('dns-zones'),
    steps: [4],
    summary:
      'Holds the names your applications use to find each other. At the cutover, a name gets the server’s new address.',
    settings: [
      'One zone, linked to the production network. The test network cannot look names up in it.',
      'Add a server and its new address to moved_servers, and Terraform writes the record.',
      'An answer is kept for five minutes, so a way back is quick too.',
      'If your own DNS servers hold these names, change the records there in the same minute.',
    ],
    docs: {
      label: 'What is Azure Private DNS?',
      url: `${LEARN}/dns/private-dns-overview`,
    },
  },
  {
    id: 'recovery-services',
    name: 'Azure Recovery Services vault',
    icon: icon('recovery-services-vaults'),
    steps: [5],
    summary:
      'Keeps the backups of the moved servers, apart from the servers themselves and with a second copy in the paired region.',
    settings: [
      'One backup a night, kept for 30 days, with the last two days ready for a fast restore.',
      'You can restore in the paired region yourself, without waiting for Microsoft to declare a disaster.',
      'Backups cannot be deleted early. The protection is on but not locked, so lock it once the 30 days suit you.',
      'You switch backup on for each server after its cutover.',
    ],
    docs: {
      label: 'Recovery Services vaults overview',
      url: `${LEARN}/backup/backup-azure-recovery-services-vault-overview`,
    },
  },
  {
    id: 'azure-monitor',
    name: 'Azure Monitor & Log Analytics',
    icon: icon('log-analytics'),
    steps: [5],
    summary:
      'One workspace for all moved servers, with a list of what to collect for Windows and another for Linux.',
    settings: [
      'Errors and warnings from the system, and sign-in messages from Linux.',
      'Processor, memory and free disk space every five minutes.',
      'You connect each server to the list for its system. In the portal, that installs the agent as well.',
      'Kept for 30 days. No alert is set up here: decide who gets woken up, then add it.',
    ],
    docs: {
      label: 'Data collection rules in Azure Monitor',
      url: `${LEARN}/azure-monitor/data-collection/data-collection-rule-overview`,
    },
  },
  {
    id: 'defender',
    name: 'Microsoft Defender for Cloud',
    icon: icon('azure-defender'),
    steps: [5],
    summary:
      'Watches the moved servers for attacks and lists what is set up badly. It counts from the moment a server exists in the subscription.',
    settings: [
      'Defender for Servers plan 1, which brings Microsoft Defender for Endpoint to each server.',
      'It is on for the whole subscription and billed for each server by the hour. Give the migration a subscription of its own.',
      'Plan 2 adds scanning without an agent and file integrity monitoring, at about three times the price.',
    ],
    docs: {
      label: 'Defender for Servers',
      url: `${LEARN}/defender-for-cloud/defender-for-servers-overview`,
    },
  },
];

const waf = azureAssessment('2026-12-28', [
  reliability(
    'RE:01',
    'reliability/simplify',
    'Keep the design simple',
    'met',
    'Servers move as they are, in small groups that already work together. Nothing is rebuilt on the way.'
  ),
  reliability(
    'RE:05',
    'reliability/redundancy',
    'Add redundancy',
    'open',
    'Each moved server is still a single machine. Where that is not enough, run two in different availability zones.'
  ),
  reliability(
    'RE:06',
    'reliability/scaling',
    'Scale in time',
    'open',
    'A moved server keeps one size. Nothing adds a second one when it gets busy.'
  ),
  reliability(
    'RE:08',
    'reliability/reliability-test',
    'Test that it holds up',
    'partly',
    'Every server is started once in the closed test network before its cutover. Failures and heavy load are not tried.'
  ),
  reliability(
    'RE:09',
    'reliability/disaster-recovery',
    'Plan for losing the region',
    'partly',
    'Backups have a second copy in the paired region and can be restored there. No plan is written and no restore is tried.'
  ),
  reliability(
    'RE:10',
    'reliability/monitoring',
    'Watch its health',
    'partly',
    'Processor, memory, disk and system errors are collected. Alerts and targets are not set.'
  ),
  security(
    'SE:04',
    'security/segmentation',
    'Separate the parts',
    'partly',
    'Tests, applications and databases are apart. All applications share one subnet, so they can still reach each other on 443.'
  ),
  security(
    'SE:05',
    'security/identity-access',
    'Limit who can do what',
    'open',
    'The servers keep the accounts and passwords they had. Nothing here moves sign-in to Microsoft Entra ID.'
  ),
  security(
    'SE:06',
    'security/networking',
    'Control traffic both ways',
    'partly',
    'What comes in is filtered at each subnet. What goes out through the NAT gateway is not.'
  ),
  security(
    'SE:07',
    'security/encryption',
    'Encrypt data',
    'partly',
    'Azure encrypts the disks and the backups. Traffic between an application and its database is as open or closed as it was before.'
  ),
  security(
    'SE:08',
    'security/harden-resources',
    'Harden every part',
    'partly',
    'No server gets a public address, and no rule lets remote sign-in through. Old software brings its old weaknesses along.'
  ),
  security(
    'SE:09',
    'security/application-secrets',
    'Protect secrets',
    'open',
    'Passwords in the configuration files of your applications move with them. There is no Key Vault in this design.'
  ),
  security(
    'SE:10',
    'security/monitor-threats',
    'Detect threats',
    'partly',
    'Defender for Servers watches each machine. Who gets its alerts, and what they do then, is yours to set.'
  ),
  cost(
    'CO:02',
    'cost-optimization/cost-model',
    'Keep a cost model',
    'met',
    'Every line for an example of 20 servers is on this page, and Azure Catalyst works out the same for your own.'
  ),
  cost(
    'CO:04',
    'cost-optimization/set-spending-guardrails',
    'Set spending guardrails',
    'partly',
    'A budget emails you at 80% spent and at 100% forecast. It does not stop anything.'
  ),
  cost(
    'CO:05',
    'cost-optimization/get-best-rates',
    'Get the best rates',
    'partly',
    'The prices count on Windows licenses you already own. Reservations are left until the sizes have settled.'
  ),
  cost(
    'CO:07',
    'cost-optimization/optimize-component-costs',
    'Pay for what you use',
    'met',
    'Each server gets the size its measured use asks for, not the size it had before.'
  ),
  cost(
    'CO:08',
    'cost-optimization/optimize-environment-costs',
    'Spend less outside production',
    'open',
    'The first wave is non-production and still runs day and night here. Switching it off at night is not set up.'
  ),
  cost(
    'CO:10',
    'cost-optimization/optimize-data-costs',
    'Spend less on data',
    'partly',
    'Logs and backups are kept for 30 days and then go. Every server has the same rule, whatever it is worth.'
  ),
  operations(
    'OE:05',
    'operational-excellence/infrastructure-as-code-design',
    'Build it from code',
    'partly',
    'The networks, the vault and the rules are in one Terraform file. The moved servers are not.'
  ),
  operations(
    'OE:07',
    'operational-excellence/observability',
    'Monitor the whole of it',
    'partly',
    'You see each server and its system. What happens inside an application is not measured.'
  ),
  operations(
    'OE:10',
    'operational-excellence/enable-automation',
    'Automate the routine',
    'partly',
    'Copying and starting the servers is done for you. Backup and monitoring are switched on by hand, server by server.'
  ),
  operations(
    'OE:11',
    'operational-excellence/safe-deployments',
    'Release in small steps',
    'met',
    'Servers move in waves, the harmless ones first, each tested before it counts and with the old machine kept as the way back.'
  ),
  performance(
    'PE:02',
    'performance-efficiency/capacity-planning',
    'Plan the capacity',
    'met',
    'Sizes come from measured peaks of processor, memory and disk, up to a month of them.'
  ),
  performance(
    'PE:03',
    'performance-efficiency/select-services',
    'Pick the right services',
    'partly',
    'A virtual machine takes everything as it is. For many databases a managed service would be the better home later.'
  ),
  performance(
    'PE:04',
    'performance-efficiency/monitoring',
    'Measure performance',
    'partly',
    'The same measurements go on after the move. Nothing compares them with the ones from before.'
  ),
  performance(
    'PE:05',
    'performance-efficiency/scale-partition',
    'Scale well',
    'open',
    'A server grows only when you give it a larger size, which restarts it.'
  ),
  performance(
    'PE:07',
    'performance-efficiency/optimize-code-infrastructure',
    'Hand work to the platform',
    'partly',
    'Azure takes over the hardware and the backups. Updating the systems and the software stays your work.'
  ),
]);

const deploymentSteps = [
  'In the Azure portal, create an Azure Catalyst project and set up its appliance next to your servers. Let it measure for a month if you can.',
  'Save the file as main.tf, fill in its variables and run terraform apply. This builds the empty target: networks, DNS zone, backup vault, workspace and Defender. It moves nothing.',
  'Join the production network to your own, over your VPN, ExpressRoute or hub. Nobody can use a moved server before that.',
  'In Azure Catalyst, put the servers into waves from the map of their connections. Start with non-production, and keep an application and its database together.',
  'Start copying the first wave. Choose the resource group and the network from the Terraform outputs, and a size and a zone for each server.',
  'Run a test migration into the test network. Sign in, check that each application starts, and then use “Clean up test migration”, or the copies keep costing money.',
  'At the cutover, let Azure Catalyst shut the old servers down and start the new ones. Put their names and addresses in moved_servers, add the ports they need to the rule lists, and run terraform apply.',
  'Switch on backup with the policy daily-30-days, connect each server to its data collection rule, and check that it shows up in Defender for Cloud.',
  'Keep the old servers switched off until everybody is content. Then choose “Complete migration”, which stops the copying, and go on with the next wave.',
];

const costAnalysis = {
  region: 'East US 2',
  checkedOn: '2026-12-28',
  source: AZURE_PRICES,
  lines: [
    costLine(
      'Servers, 20 Standard_D2s_v5',
      SERVERS * HOURS,
      'server hours',
      0.096,
      'Linux, or Windows with licenses of your own through Azure Hybrid Benefit.'
    ),
    costLine('Server disks, 20 Standard SSD of 128 GB', SERVERS, 'disks', 9.6),
    costLine('Azure Backup, protected servers', SERVERS, 'servers', 10),
    costLine(
      'Backup storage, with a copy you can restore in the paired region',
      3200,
      'GB',
      0.0569,
      '2,000 GB for the first copies and 1,200 GB for 30 days of changes.'
    ),
    costLine('Defender for Servers, plan 1', SERVERS * HOURS, 'server hours', 0.00672),
    costLine('Log Analytics, 20 GB with the first 5 free', 15, 'GB', 2.76),
    costLine('NAT Gateway', HOURS, 'hours', 0.045),
    costLine('Public address of the NAT Gateway', HOURS, 'hours', 0.005),
    costLine('Private DNS zone', 1, 'zone', 0.5),
  ],
  assumptions: [
    'An example estate: 20 small servers, all moved, running day and night. Each has 2 vCPUs, 8 GB of memory and one disk of 128 GB with 100 GB used. Put your own numbers in its place.',
    'About 2% of the data changes each day, and 1 GB of logs comes from each server in a month.',
    'The move itself is not in it: storage for the copies, servers started for a test, and Azure Catalyst after its 180 free days for a server.',
    'The link to your own network is not in it either. A VPN or ExpressRoute gateway has its own price.',
    'Not listed because they follow your use: disk operations, snapshots for fast restore, and data through the NAT gateway.',
    'Pay-as-you-go prices in US dollars, before tax and before any discount you have.',
  ],
  optimizations: [
    'Reserve the servers for one or three years once their sizes have settled, not before.',
    'Switch non-production servers off at night and at weekends. A stopped and deallocated server pays for its disk only.',
    'Turn off what the map of connections shows nobody uses. A server that does not move costs nothing.',
    'Keep one copy of the backups in the region, not two, for servers you could rebuild. That needs a second vault.',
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
