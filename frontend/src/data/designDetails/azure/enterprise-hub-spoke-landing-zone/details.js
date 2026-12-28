/**
 * The deep dive of "Enterprise Hub-and-Spoke Landing Zone": its services, its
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
    id: 'virtual-network',
    name: 'Azure Virtual Network & Peering',
    icon: icon('virtual-network'),
    steps: [1, 3],
    summary:
      'One hub network and two spokes, each in a subscription of its own. Each spoke is joined to the hub and never to the other spoke.',
    settings: [
      'The hub has three subnets: one for the firewall, one for the gateway, one for DNS.',
      'Each spoke has one empty subnet for its workload, with no way to the internet of its own.',
      'The hub lends its gateway to the spokes, so no spoke needs a gateway.',
      'The ranges are 10.0.0.0/22, 10.1.0.0/22 and 10.2.0.0/22. They must not overlap your own network.',
    ],
    docs: {
      label: 'Hub-and-spoke network topology',
      url: `${LEARN}/networking/design-guide/hub-spoke`,
    },
  },
  {
    id: 'gateway',
    name: 'VPN or ExpressRoute gateway',
    icon: icon('virtual-network-gateways'),
    steps: [1],
    summary:
      'The door between your own network and Azure. The Terraform builds a VPN gateway, because an ExpressRoute circuit has to be ordered from a provider first.',
    settings: [
      'Size VpnGw1AZ: up to 650 Mbps, spread over availability zones.',
      'Two instances work at the same time, each with a public address, so your device keeps two tunnels.',
      'The tunnel uses AES-256 and a key of 32 characters or more.',
      'A route table on its subnet sends what arrives to the firewall and not straight to a spoke.',
    ],
    docs: {
      label: 'About gateway SKUs',
      url: `${LEARN}/vpn-gateway/about-gateway-skus`,
    },
  },
  {
    id: 'firewall',
    name: 'Azure Firewall Premium',
    icon: icon('firewalls'),
    steps: [2, 3],
    summary:
      'The one place where traffic crosses a boundary: between your network and Azure, between two spokes, and out to the internet. It refuses what no rule allows.',
    settings: [
      'Private networks may reach the spokes on port 443, and the spokes may reach each other on 443.',
      'The internet is open for the sites you name and for Windows Update.',
      'Traffic that matches a known attack is blocked, and so is traffic to addresses Microsoft knows as harmful.',
      'It reads the name of an HTTPS site, not the content. TLS inspection needs a certificate authority of yours, so it is off.',
      'Azure spreads it over availability zones and adds instances when it gets busy.',
    ],
    docs: {
      label: 'Azure Firewall features by SKU',
      url: `${LEARN}/firewall/features-by-sku`,
    },
  },
  {
    id: 'routes-and-rules',
    name: 'Route tables & NSGs',
    icon: icon('route-tables'),
    steps: [3, 5],
    summary:
      'The route tables make the firewall the only way out of a spoke. The network security groups are a second check at the workload’s own door.',
    settings: [
      'Each spoke sends 0.0.0.0/0 to the firewall’s private address.',
      'Routes from the gateway are switched off in the spokes. They are more exact than 0.0.0.0/0 and would go around the firewall.',
      'Each workload subnet lets in 443 from your network and the spokes, and health checks from Azure. The rest is refused.',
    ],
    docs: {
      label: 'Use Azure Firewall to route a hub and spoke topology',
      url: `${LEARN}/firewall/firewall-multi-hub-spoke`,
    },
  },
  {
    id: 'dns-resolver',
    name: 'Azure DNS Private Resolver',
    icon: icon('dns-private-resolver'),
    steps: [4],
    summary:
      'Answers name questions from the spokes and from your own network, so a private name leads to a private address everywhere.',
    settings: [
      'One inbound endpoint at a fixed address, 10.0.0.100, in a subnet of its own.',
      'Both spokes use that address as their DNS server.',
      'Up to 10,000 questions a second, and it runs in every availability zone.',
      'No outbound endpoint: the spokes cannot look up names that only your own DNS servers know. Add one if they have to.',
    ],
    docs: {
      label: 'What is Azure DNS Private Resolver?',
      url: `${LEARN}/dns/dns-private-resolver-overview`,
    },
  },
  {
    id: 'private-dns',
    name: 'Azure Private DNS zones',
    icon: icon('dns-zones'),
    steps: [4],
    summary:
      'Hold the private addresses of Azure services that sit behind a private endpoint in one of the spokes.',
    settings: [
      'Four zones to begin with: Blob Storage, Azure SQL, Key Vault and App Service.',
      'Linked to the hub only. The resolver looks there for everybody.',
      'A team that adds a private endpoint writes its record here, so it needs a role on these zones.',
    ],
    docs: {
      label: 'Private endpoint DNS zone names',
      url: `${LEARN}/private-link/private-endpoint-dns`,
    },
  },
  {
    id: 'policy',
    name: 'Management group & Azure Policy',
    icon: icon('policy'),
    steps: [5],
    summary:
      'One management group above the subscriptions. A policy on the group counts for every subscription inside it, also for one that joins later.',
    settings: [
      'Two policies refuse: resources and resource groups only in the regions you list.',
      'Two policies report: subnets with no network security group, and services that send their logs nowhere.',
      'The group starts empty. You move the subscriptions in yourself, because that changes what they inherit.',
    ],
    docs: {
      label: 'Azure Policy built-in definitions',
      url: 'https://learn.microsoft.com/en-us/azure/governance/policy/samples/built-in-policies',
    },
  },
  {
    id: 'log-analytics',
    name: 'Azure Monitor & Log Analytics',
    icon: icon('log-analytics'),
    steps: [2, 5],
    summary:
      'Keeps what the firewall and the gateway report, so you can see what was refused and when a tunnel went down.',
    settings: [
      'From the firewall: every rule that matched, every attack it recognized, and how busy it is.',
      'From the gateway: its tunnels, its routes and its own events.',
      'Kept for 30 days. No alert is set up here: decide who gets woken up, then add it.',
    ],
    docs: {
      label: 'Log Analytics workspaces',
      url: `${LEARN}/azure-monitor/logs/log-analytics-workspace-overview`,
    },
  },
];

const waf = azureAssessment('2026-12-28', [
  reliability(
    'RE:01',
    'reliability/simplify',
    'Keep the design simple',
    'partly',
    'Azure runs every part. Still, a request between two spokes crosses two peerings, two route tables and a firewall.'
  ),
  reliability(
    'RE:05',
    'reliability/redundancy',
    'Add redundancy',
    'partly',
    'The firewall, the gateway and the resolver run in more than one availability zone. The VPN device at your end is one machine.'
  ),
  reliability(
    'RE:06',
    'reliability/scaling',
    'Scale in time',
    'partly',
    'The firewall adds instances by itself, in five to seven minutes. The gateway keeps the size you gave it.'
  ),
  reliability(
    'RE:07',
    'reliability/self-preservation',
    'Heal by itself',
    'met',
    'Azure replaces a firewall instance that fails, and the second gateway instance carries on when the first one stops.'
  ),
  reliability(
    'RE:09',
    'reliability/disaster-recovery',
    'Plan for losing the region',
    'open',
    'The hub is in one region. If that region is lost, so is the way to every spoke, and no second hub stands ready.'
  ),
  reliability(
    'RE:10',
    'reliability/monitoring',
    'Watch its health',
    'partly',
    'The firewall and the gateway send logs and measurements. No alert tells you when a tunnel drops.'
  ),
  security(
    'SE:01',
    'security/establish-baseline',
    'Set a baseline',
    'partly',
    'Four policies count for every subscription. A full baseline has many more, and it is yours to choose.'
  ),
  security(
    'SE:04',
    'security/segmentation',
    'Separate the parts',
    'met',
    'Each workload has its own subscription, network and rule list, and the hub is apart from them all.'
  ),
  security(
    'SE:05',
    'security/identity-access',
    'Limit who can do what',
    'open',
    'This design gives nobody a role. Who may change the hub, and who may only change a spoke, you set in your tenant.'
  ),
  security(
    'SE:06',
    'security/networking',
    'Control traffic both ways',
    'met',
    'Traffic in, out and between the spokes passes a firewall that refuses what is not named, and then a rule list at the subnet.'
  ),
  security(
    'SE:07',
    'security/encryption',
    'Encrypt data',
    'partly',
    'The VPN is encrypted with AES-256. Inside Azure this design adds no encryption, so each workload has to use HTTPS.'
  ),
  security(
    'SE:08',
    'security/harden-resources',
    'Harden every part',
    'met',
    'No spoke has a public address or a way out of its own, and the firewall blocks known attacks and harmful addresses.'
  ),
  security(
    'SE:09',
    'security/application-secrets',
    'Protect secrets',
    'open',
    'You type the VPN key in as a variable, and it is kept in the Terraform state. Nothing changes it on a schedule.'
  ),
  security(
    'SE:10',
    'security/monitor-threats',
    'Detect threats',
    'partly',
    'The firewall recognizes attacks and logs them. Nobody is told, and Microsoft Defender for Cloud is not switched on here.'
  ),
  cost(
    'CO:02',
    'cost-optimization/cost-model',
    'Keep a cost model',
    'met',
    'Every line of the hub’s monthly cost is on this page, with its price and the day it was read.'
  ),
  cost(
    'CO:04',
    'cost-optimization/set-spending-guardrails',
    'Set spending guardrails',
    'partly',
    'A budget on the hub emails you at 80% spent and at 100% forecast. It stops nothing, and the spokes have no budget here.'
  ),
  cost(
    'CO:05',
    'cost-optimization/get-best-rates',
    'Get the best rates',
    'open',
    'Prices here are pay-as-you-go. No commitment or discount of yours is counted in.'
  ),
  cost(
    'CO:07',
    'cost-optimization/optimize-component-costs',
    'Pay for what you use',
    'partly',
    'Premium is there to block attacks by their pattern. Without that need, the Standard firewall costs $365 a month less.'
  ),
  cost(
    'CO:08',
    'cost-optimization/optimize-environment-costs',
    'Spend less outside production',
    'open',
    'There is one hub, and test workloads share it or pay for a second one. No cheaper test hub is described.'
  ),
  cost(
    'CO:14',
    'cost-optimization/consolidation',
    'Share what can be shared',
    'met',
    'One firewall, one gateway and one resolver serve every spoke, so a new spoke adds almost nothing to the fixed cost.'
  ),
  operations(
    'OE:05',
    'operational-excellence/infrastructure-as-code-design',
    'Build it from code',
    'met',
    'The hub, the spokes, the rules and the policies are in one Terraform file.'
  ),
  operations(
    'OE:07',
    'operational-excellence/observability',
    'Monitor the whole of it',
    'partly',
    'You see what the firewall and the gateway do. Traffic that stays inside a spoke is not recorded.'
  ),
  operations(
    'OE:10',
    'operational-excellence/enable-automation',
    'Automate the routine',
    'partly',
    'Policies check a new subscription by themselves. Adding a spoke is still a block to copy and a subscription to move.'
  ),
  operations(
    'OE:11',
    'operational-excellence/safe-deployments',
    'Release in small steps',
    'open',
    'One wrong firewall rule reaches every spoke at once. There is no second hub to try a change in first.'
  ),
  performance(
    'PE:03',
    'performance-efficiency/select-services',
    'Pick the right services',
    'met',
    'The firewall grows with the traffic, and the gateway can be given a larger size when 650 Mbps is not enough.'
  ),
  performance(
    'PE:04',
    'performance-efficiency/monitoring',
    'Measure performance',
    'partly',
    'Measurements of the firewall and the gateway are kept. There is no target to hold them against.'
  ),
  performance(
    'PE:05',
    'performance-efficiency/scale-partition',
    'Scale well',
    'partly',
    'You grow by adding a spoke, which is a clean unit. All of them share one firewall and one gateway.'
  ),
  performance(
    'PE:07',
    'performance-efficiency/optimize-code-infrastructure',
    'Hand work to the platform',
    'met',
    'Filtering, name lookups and the VPN are Azure services. There is no server of yours to run in the hub.'
  ),
]);

const deploymentSteps = [
  'Check that 10.0.0.0/22, 10.1.0.0/22 and 10.2.0.0/22 are free in your own network. Change them in the file if they are not.',
  'Save the file as main.tf and fill in its variables. You need Owner on the three subscriptions, and the right to create a management group.',
  'Run terraform apply. The gateway alone can take 45 minutes or more, so start it when you can leave it.',
  'Set up your VPN device with the two addresses in the output vpn_public_addresses, your key, and the algorithms in the file. Check that both tunnels are up.',
  'On your own DNS servers, forward the privatelink names to the address in the output dns_server_address.',
  'Look at which policies and roles each subscription inherits today. Then move the three subscriptions into the new management group, in the Azure portal.',
  'Put a small test server in each spoke. Check that a site on your list opens, that another one is refused, and that both show up in the firewall’s logs.',
  'Watch the firewall’s attack log for the first weeks. If it blocks something you need, set intrusion_mode to Alert while you find out why.',
];

const costAnalysis = {
  region: 'East US 2',
  checkedOn: '2026-12-28',
  source: AZURE_PRICES,
  lines: [
    costLine('Azure Firewall Premium, always on', HOURS, 'hours', 1.75),
    costLine('Traffic through the firewall', 500, 'GB', 0.016),
    costLine(
      'VPN gateway, VpnGw1AZ',
      HOURS,
      'hours',
      0.21,
      'The first 10 tunnels are in the price.'
    ),
    costLine('Public addresses, one firewall and two gateway', 3 * HOURS, 'address hours', 0.005),
    costLine('DNS Private Resolver, one inbound endpoint', 1, 'endpoint', 180),
    costLine('Private DNS zones', 4, 'zones', 0.5),
    costLine(
      'Peering between the hub and the spokes',
      1000,
      'GB',
      0.01,
      '500 GB, counted once as it leaves a network and once as it enters the next.'
    ),
    costLine('Log Analytics, 20 GB with the first 5 free', 15, 'GB', 2.76),
  ],
  assumptions: [
    'The hub and two empty spokes. What your workloads cost comes on top.',
    'A VPN. ExpressRoute has other prices: a gateway of its own, and a circuit from your provider.',
    '500 GB a month through the firewall, all of it over one peering, and 20 GB of logs.',
    'Up to 100 GB a month sent to the internet, which is Azure’s free allowance.',
    'Management groups and Azure Policy have no price of their own here. DNS questions are not listed, because their number is yours.',
    'Pay-as-you-go prices in US dollars, before tax and before any discount you have.',
  ],
  optimizations: [
    'Use Azure Firewall Standard if you do not need attack patterns or TLS inspection. It costs $365 a month less.',
    'Leave the DNS Private Resolver out until somebody outside Azure has to look up private names. Then link the zones to each spoke.',
    'Put services that talk to each other all day in the same spoke. Traffic between spokes pays for two peerings and the firewall.',
    'Share one hub among many spokes. The hub costs nearly the same for two as for ten.',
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
