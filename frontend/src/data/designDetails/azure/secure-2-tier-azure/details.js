/**
 * The deep dive of "Secure 2-Tier Application on Azure": its services, its
 * Well-Architected assessment, how to build it and what it costs.
 *
 * Loaded only when somebody opens the design (see ../../index.js). What every
 * field means: docs/content/design-details.md.
 */
import terraformCode from './main.tf?raw';

const LEARN = 'https://learn.microsoft.com/en-us/azure';
const icon = (name) => `/diagrams/icons/azure/${name}.svg`;

// The `steps` of a service are the numbers of "How it works" it takes part in.
const serviceDetails = [
  {
    id: 'application-gateway',
    name: 'Azure Application Gateway (WAF v2)',
    icon: icon('application-gateway'),
    steps: [1, 2, 3],
    summary:
      'The only public way in. It ends the TLS connection, checks the request against the firewall rules, and opens a second TLS connection to a web server.',
    settings: [
      'WAF in Prevention mode: a request that matches a rule is blocked, not only logged.',
      'Microsoft Default Rule Set 2.2, Bot Manager 1.1, and a limit of 300 requests a minute from one address.',
      'Two instances always ready and ten at most, spread over three availability zones.',
      'Listens on 443 only. The certificate comes from Key Vault, and a renewed one is picked up by itself.',
    ],
    docs: {
      label: 'Web Application Firewall on Application Gateway',
      url: `${LEARN}/web-application-firewall/ag/ag-overview`,
    },
  },
  {
    id: 'virtual-network',
    name: 'Azure Virtual Network & NSGs',
    icon: icon('virtual-network'),
    steps: [3, 5, 7],
    summary:
      'One network with a subnet for each job, and a rule list on the web and database subnets that lets in the one thing each of them needs.',
    settings: [
      'Web subnet: 443 from the ingress subnet. Everything else coming in is refused.',
      'Database subnet: 1433 from the web subnet. Everything else coming in is refused.',
      'Network policies for private endpoints are switched on, or the database rules would skip the private endpoint.',
      'Flow logs on the whole virtual network, kept for 30 days.',
    ],
    docs: {
      label: 'Network security groups',
      url: `${LEARN}/virtual-network/network-security-groups-overview`,
    },
  },
  {
    id: 'nat-gateway',
    name: 'Azure NAT Gateway',
    icon: icon('nat-gateway'),
    steps: [],
    summary:
      'The way out for the web tier: system updates and the monitoring agent. No request from a user depends on it.',
    settings: [
      'Attached to the web subnet, with a public address of its own.',
      'Nobody on the internet can start a connection through it.',
      'It does not filter where the servers go. To allow only named sites, put Azure Firewall in its place and add its cost.',
    ],
    docs: {
      label: 'What is Azure NAT Gateway?',
      url: `${LEARN}/nat-gateway/nat-overview`,
    },
  },
  {
    id: 'web-tier',
    name: 'Virtual Machine Scale Set',
    icon: icon('virtual-machine-scale-set'),
    steps: [3, 4, 5],
    summary:
      'The servers that run your application. They have no public address, and each one is replaced by itself when it stops answering.',
    settings: [
      'Two Standard_D2s_v5 servers on Ubuntu 24.04, spread over zones, growing to six when the average CPU passes 70%.',
      'Every server answers /healthz over HTTPS. One that stops is repaired after 30 minutes of grace.',
      'System updates go out in batches, and are taken back when the new batch fails.',
      'Sign-in by SSH key only, and no rule lets SSH in. Add Azure Bastion if you need to reach a server.',
    ],
    docs: {
      label: 'Virtual Machine Scale Sets',
      url: `${LEARN}/virtual-machine-scale-sets/overview`,
    },
  },
  {
    id: 'private-endpoint',
    name: 'Azure Private Endpoint',
    icon: icon('private-endpoint'),
    steps: [5, 6],
    summary:
      'Gives the database a private address inside the database subnet, so the web tier reaches it without leaving the network.',
    settings: [
      'One endpoint for the SQL server, in the database subnet.',
      'A private DNS zone, privatelink.database.windows.net, makes the usual server name answer with the private address.',
      'Your connection string does not change.',
    ],
    docs: {
      label: 'What is a private endpoint?',
      url: `${LEARN}/private-link/private-endpoint-overview`,
    },
  },
  {
    id: 'azure-sql',
    name: 'Azure SQL Database',
    icon: icon('sql-database'),
    steps: [6, 7],
    summary:
      'The data tier, run by Microsoft. It has no public address and no SQL passwords: people and servers sign in with Microsoft Entra ID.',
    settings: [
      'General Purpose, 2 vCores, 32 GB, with copies in different availability zones.',
      'Public network access off, TLS 1.2 or newer, Entra-only sign-in.',
      'Restore to any moment in the last 7 days. Backups are also kept in the paired region.',
      'Audit records go to Log Analytics.',
    ],
    docs: {
      label: 'Zone redundancy in Azure SQL Database',
      url: `${LEARN}/azure-sql/database/high-availability-sla-local-zone-redundancy`,
    },
  },
  {
    id: 'entra-id',
    name: 'Microsoft Entra ID',
    icon: icon('entra-id'),
    steps: [4],
    summary:
      'Gives the web servers and the gateway an identity of their own, so no password for Azure is written down anywhere.',
    settings: [
      'The web servers have a system-assigned identity: it may read secrets, and it is a user in the database.',
      'The gateway has an identity of its own that may only read its certificate and the other secrets in this vault.',
      'An Entra group administers the database, so people come and go without a change here.',
    ],
    docs: {
      label: 'Managed identities for Azure resources',
      url: 'https://learn.microsoft.com/en-us/entra/identity/managed-identities-azure-resources/overview',
    },
  },
  {
    id: 'key-vault',
    name: 'Azure Key Vault',
    icon: icon('key-vault'),
    steps: [4],
    summary:
      'Holds the TLS certificate and the secrets your application needs, and answers only the two subnets that use it.',
    settings: [
      'Its firewall refuses every network but the ingress and web subnets.',
      'Access is given by role, not by access policy, and each identity can read but not change.',
      'Purge protection is on, so a deleted vault can be brought back.',
      'Every read is logged.',
    ],
    docs: {
      label: 'Key Vault network security',
      url: `${LEARN}/key-vault/general/network-security`,
    },
  },
  {
    id: 'log-analytics',
    name: 'Azure Monitor & Log Analytics',
    icon: icon('log-analytics'),
    steps: [7],
    summary:
      'One place to look. Firewall blocks, network flows, server messages and database audit records land in the same workspace.',
    settings: [
      'Firewall and access logs from the gateway, audit records from Azure SQL and Key Vault.',
      'Virtual network flow logs through traffic analytics, every 60 minutes.',
      'Warnings and sign-ins from the web servers.',
      'Kept for 30 days. No alert is set up here: decide who gets woken up, then add it.',
    ],
    docs: {
      label: 'Log Analytics workspaces',
      url: `${LEARN}/azure-monitor/logs/log-analytics-workspace-overview`,
    },
  },
];

const WAF = `${LEARN}/well-architected`;
const item = (pillar, path, code, title, result, why) => ({
  pillar,
  code,
  title,
  url: `${WAF}/${path}`,
  result,
  why,
});
const security = (...rest) => item('security', ...rest);
const reliability = (...rest) => item('reliability', ...rest);
const cost = (...rest) => item('costOptimization', ...rest);
const operations = (...rest) => item('operationalExcellence', ...rest);
const performance = (...rest) => item('performanceEfficiency', ...rest);

// Microsoft's own review checklist, one line for each recommendation that a
// design can meet or miss. The rest are about how a team works (training,
// tests, on-call), so they are counted in `checklistLength` and not scored.
const waf = {
  provider: 'azure',
  checkedOn: '2026-12-28',
  checklistLength: {
    reliability: 10,
    security: 12,
    costOptimization: 14,
    operationalExcellence: 11,
    performanceEfficiency: 12,
  },
  checklist: [
    reliability(
      'reliability/simplify',
      'RE:01',
      'Keep the design simple',
      'met',
      'Two tiers, one region, and services Azure runs for you wherever there is one.'
    ),
    reliability(
      'reliability/redundancy',
      'RE:05',
      'Add redundancy',
      'met',
      'The gateway, the web servers and the database all run in more than one availability zone.'
    ),
    reliability(
      'reliability/scaling',
      'RE:06',
      'Scale in time',
      'partly',
      'The gateway and the web tier scale by themselves. The database does not: you change its size.'
    ),
    reliability(
      'reliability/self-preservation',
      'RE:07',
      'Heal by itself',
      'partly',
      'Unhealthy servers are taken out and replaced. Retries and timeouts are your application’s part.'
    ),
    reliability(
      'reliability/disaster-recovery',
      'RE:09',
      'Plan for losing the region',
      'open',
      'There is one region. Backups are copied to another, but nothing is ready there and no plan is written.'
    ),
    reliability(
      'reliability/monitoring',
      'RE:10',
      'Watch its health',
      'partly',
      'Health checks and logs are in place. Alerts and targets are not.'
    ),
    security(
      'security/segmentation',
      'SE:04',
      'Separate the parts',
      'met',
      'A subnet for each tier, a rule list on both inner subnets, and an identity for each part.'
    ),
    security(
      'security/identity-access',
      'SE:05',
      'Limit who can do what',
      'partly',
      'No passwords between services, and read-only roles. Conditional access and just-in-time rights for people are set in your tenant.'
    ),
    security(
      'security/networking',
      'SE:06',
      'Control traffic both ways',
      'partly',
      'What comes in is filtered three times. What goes out from the web tier is not filtered.'
    ),
    security(
      'security/encryption',
      'SE:07',
      'Encrypt data',
      'met',
      'TLS on every hop, the one behind the gateway included. Azure encrypts the disks, the database and the vault at rest.'
    ),
    security(
      'security/harden-resources',
      'SE:08',
      'Harden every part',
      'met',
      'No public address behind the gateway, no passwords on the servers, secure boot, and automatic system updates.'
    ),
    security(
      'security/application-secrets',
      'SE:09',
      'Protect secrets',
      'partly',
      'Secrets sit in a closed vault and every read is logged. Changing them on a schedule is not set up.'
    ),
    security(
      'security/monitor-threats',
      'SE:10',
      'Detect threats',
      'partly',
      'The logs are all in one place. Microsoft Defender for Cloud and alerts are not switched on here.'
    ),
    cost(
      'cost-optimization/cost-model',
      'CO:02',
      'Keep a cost model',
      'met',
      'Every line of the monthly cost is on this page, with its price and the day it was read.'
    ),
    cost(
      'cost-optimization/set-spending-guardrails',
      'CO:04',
      'Set spending guardrails',
      'partly',
      'A budget emails you at 80% spent and at 100% forecast. It does not stop anything.'
    ),
    cost(
      'cost-optimization/get-best-rates',
      'CO:05',
      'Get the best rates',
      'open',
      'Prices here are pay-as-you-go. A reservation is a commitment, so it is yours to make.'
    ),
    cost(
      'cost-optimization/optimize-environment-costs',
      'CO:08',
      'Spend less outside production',
      'open',
      'This is the production size only. A test copy can run without zones, with a smaller database, and off at night.'
    ),
    cost(
      'cost-optimization/optimize-data-costs',
      'CO:10',
      'Spend less on data',
      'partly',
      'Logs are kept for 30 days and backups for 7. Cheaper plans for the busy log tables are not used.'
    ),
    cost(
      'cost-optimization/optimize-scaling-costs',
      'CO:12',
      'Scale with the cost in mind',
      'met',
      'The web tier and the gateway grow with demand and shrink after it, each with a limit.'
    ),
    operations(
      'operational-excellence/infrastructure-as-code-design',
      'OE:05',
      'Build it from code',
      'met',
      'Everything in the diagram is in one Terraform file.'
    ),
    operations(
      'operational-excellence/observability',
      'OE:07',
      'Monitor the whole of it',
      'partly',
      'The platform’s logs are collected. Traces and measurements from inside your application are not.'
    ),
    operations(
      'operational-excellence/enable-automation',
      'OE:10',
      'Automate the routine',
      'partly',
      'Updates, repair, scaling and certificate renewal run by themselves. Importing the first certificate does not.'
    ),
    operations(
      'operational-excellence/safe-deployments',
      'OE:11',
      'Release in small steps',
      'partly',
      'Server changes roll out in batches and stop when a batch fails. There is no second environment to try them in first.'
    ),
    performance(
      'performance-efficiency/select-services',
      'PE:03',
      'Pick the right services',
      'met',
      'Each service can grow in place: more gateway capacity, more servers, more database cores.'
    ),
    performance(
      'performance-efficiency/monitoring',
      'PE:04',
      'Measure performance',
      'partly',
      'CPU and gateway measurements are there. Nothing measures what a user waits for.'
    ),
    performance(
      'performance-efficiency/scale-partition',
      'PE:05',
      'Scale well',
      'partly',
      'The web tier adds servers on CPU. The database is one unit and is not split.'
    ),
    performance(
      'performance-efficiency/optimize-code-infrastructure',
      'PE:07',
      'Hand work to the platform',
      'met',
      'TLS for visitors, load balancing, backups and patching are done by Azure, not by your code.'
    ),
  ],
};

// What was done with main.tf, and what was not. The first half is the job in
// .github/workflows/design-terraform.yml.
const terraformChecked =
  'Every change to this file goes through terraform fmt and terraform validate, which check its form and its names. It has not been applied to a subscription, so read the plan before you say yes to it.';

const deploymentSteps = [
  'Save the file as main.tf and fill in its variables. Leave the certificate for step 3.',
  'Create the vault first: put your own address in admin_ip_rules and run terraform apply -target=azurerm_key_vault.main. Then give yourself the Key Vault Certificates Officer role on it.',
  'Import your TLS certificate into the vault under the name you gave in certificate_name.',
  'Run terraform apply for the rest. The gateway reads the certificate as it starts, which is why it could not come first.',
  'In the database, as a member of the admin group, create a user for the web servers’ identity (its name is in the output web_identity_name) and give it only the roles your application needs.',
  'Empty admin_ip_rules and apply again, so that only the two subnets reach the vault.',
  'Open the gateway’s address with your domain name set in your hosts file, check that the page loads and that a request with a script tag in it is refused, then point DNS to it.',
];

// One line of the monthly cost: how many, of what, at what price.
const line = (label, quantity, unit, unitPrice, note = '') => ({
  label,
  quantity,
  unit,
  unitPrice,
  note,
});
const HOURS = 730;

const costAnalysis = {
  region: 'East US 2',
  checkedOn: '2026-12-28',
  source: {
    label: 'Azure Retail Prices',
    url: 'https://learn.microsoft.com/en-us/rest/api/cost-management/retail-prices/azure-retail-prices',
  },
  lines: [
    line('Application Gateway WAF v2, always on', HOURS, 'hours', 0.36),
    line(
      'Application Gateway capacity kept ready',
      20 * HOURS,
      'capacity unit hours',
      0.0144,
      'Two instances hold 20 units. Traffic pays only for what goes past them.'
    ),
    line('Web servers, 2 Standard_D2s_v5', 2 * HOURS, 'server hours', 0.096),
    line('Server disks, 2 Standard SSD of 64 GB', 2, 'disks', 4.8),
    line(
      'Azure SQL, General Purpose, 2 vCores, zone redundant',
      1,
      'month',
      501.529,
      'With the SQL license. It is less if you bring your own.'
    ),
    line('Azure SQL storage', 32, 'GB', 0.23),
    line('NAT Gateway', HOURS, 'hours', 0.045),
    line('Public addresses, one in and one out', 2 * HOURS, 'address hours', 0.005),
    line('Private endpoint', HOURS, 'hours', 0.01),
    line('Private DNS zone', 1, 'zone', 0.5),
    line('Log Analytics, 15 GB with the first 5 free', 10, 'GB', 2.76),
    line('Traffic analytics', 5, 'GB', 2.3),
  ],
  assumptions: [
    'A small production site: two web servers day and night, 15 GB of logs and 5 GB of flow logs a month.',
    'Up to 100 GB a month sent to visitors, which is Azure’s free allowance.',
    'Under a dollar each, so not listed: Key Vault, the flow log storage, and data through the NAT gateway and the private endpoint.',
    'Pay-as-you-go prices in US dollars, before tax and before any discount you have.',
  ],
  optimizations: [
    'Reserve the database cores and the web servers for one or three years once the sizes have settled.',
    'Bring SQL Server licenses you already pay for, with Azure Hybrid Benefit.',
    'In a test copy, set the gateway’s min_capacity to 0 and turn off zone redundancy in Azure SQL.',
    'Move log tables you rarely search to the Basic plan.',
  ],
};

export default {
  serviceDetails,
  waf,
  terraformCode,
  terraformChecked,
  deploymentSteps,
  costAnalysis,
};
