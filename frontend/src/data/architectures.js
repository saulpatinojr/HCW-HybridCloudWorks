// Small builders for the rows that repeat in every architecture below. Each one
// returns the same plain object the pages read, with the keys in the same
// order, so the lists stay short enough to scan.

/** One step of the request-flow strip on the detail page. */
const stage = (id, title, subtitle, boundary, guardrail) => ({
  id,
  title,
  subtitle,
  boundary,
  guardrail,
});

/** A clickable marker on the diagram; `[x, y]` is its position in percent. */
const hotspot = (id, [x, y], label, tooltip, description) => ({
  id,
  x,
  y,
  label,
  tooltip,
  description,
});

/** One cloud service, the job it does in this architecture, and its picture. */
const service = (name, icon, role, picture) => ({ name, icon, role, ...(picture && { picture }) });

/** The vendor's own icon of an Azure service, shown in place of `icon`. */
const azureIcon = (name) => `/diagrams/icons/azure/${name}.svg`;

/** The same, of an AWS service. */
const awsIcon = (name) => `/diagrams/icons/aws/${name}.svg`;

/** The same, of a Google Cloud service. */
const gcpIcon = (name) => `/diagrams/icons/gcp/${name}.svg`;

/** The day the prices in the cost traps were read on the providers' own pages. */
const PRICES_READ = '2026-12-28';

/**
 * A billing surprise to watch for, and how to avoid it. One that names a price
 * gives the provider's page it was read on, in US dollars and a US region.
 */
const costTrap = (service, trap, mitigation, page) => ({
  service,
  trap,
  mitigation,
  ...(page && { source: { url: page, readOn: PRICES_READ } }),
});

export const azureArchitectures = {
  'secure-2-tier-azure': {
    title: 'Secure 2-Tier Application on Azure',
    category: 'Security & Networking',
    complexity: 'Level 300',
    description:
      'A simple, secure and scalable two-tier web and data architecture on Azure using Application Gateway with WAF, segmented VNet subnets with NSGs, and Private Link to Azure SQL.',
    promise:
      'A simple, secure and scalable architecture using Application Gateway with WAF, segmented VNet subnets with NSGs, and a Private Endpoint to Azure SQL.',
    estimatedCost: 'About $1,220 a month',
    topology: {
      caption: 'Request flow across the Azure Resource Group & Virtual Network boundary',
      surrounding: [
        'Microsoft Entra ID',
        'Azure Key Vault',
        'Log Analytics Workspace',
        'Resource Group',
      ],
      stages: [
        stage(
          'users-internet',
          'Users & Internet',
          'HTTPS (TLS 1.2+) client traffic entering over the public edge.',
          'Edge',
          'DNS + TLS 1.2+'
        ),
        stage(
          'app-gateway-waf',
          'Application Gateway + WAF',
          'Layer-7 load balancer running Microsoft’s managed rules in Prevention mode.',
          'Ingress Subnet',
          'WAF v2 Prevention'
        ),
        stage(
          'web-subnet',
          'Web Tier Subnet',
          'Compute instances (a virtual machine scale set) isolated behind a dedicated Web NSG.',
          'VNet, Web NSG',
          'Allow 443 from AppGW only'
        ),
        stage(
          'db-subnet',
          'Database Tier Subnet',
          'Dedicated data subnet locked down with a strict Database NSG.',
          'VNet, DB NSG',
          'Allow 1433 from Web Subnet'
        ),
        stage(
          'private-endpoint-sql',
          'Private Endpoint → Azure SQL',
          'Private Link NIC mapped via Private DNS Zone to Azure SQL Database.',
          'Private Link',
          'Public access disabled'
        ),
      ],
    },
    hotspots: [
      {
        id: 'spot-waf',
        x: 22,
        y: 45,
        label: 'Application Gateway with WAF v2',
        description:
          'Checks every HTTPS request against Microsoft’s Default Rule Set before forwarding it to the web subnet.',
      },
      {
        id: 'spot-web-nsg',
        x: 48,
        y: 45,
        label: 'Web Subnet & NSG',
        description:
          'Accepts traffic only from the Application Gateway subnet and uses Managed Identity to read secrets from Key Vault.',
      },
      {
        id: 'spot-sql-pe',
        x: 78,
        y: 45,
        label: 'Private Endpoint to Azure SQL',
        description:
          'Routes SQL traffic over a private IP inside the database subnet with public network access disabled on the logical SQL server.',
      },
    ],
    howItWorks: [
      'Users send HTTPS requests from the internet to the public frontend IP of Azure Application Gateway.',
      'Web Application Firewall (WAF v2) checks each request against Microsoft’s Default Rule Set, which is built on the OWASP rules, and blocks what matches.',
      'Application Gateway sends the rest on, over HTTPS again, to the Web Subnet, where a Network Security Group (NSG) lets in only the gateway subnet.',
      'The web tier gets a token from Microsoft Entra ID with its Managed Identity and uses it to read its secrets from Azure Key Vault. The gateway reads its TLS certificate from the same vault.',
      'Database queries travel from the Web Subnet to the Database Subnet, where a second NSG allows port 1433 only from the Web Subnet.',
      'A Private Endpoint in the Database Subnet carries them over Microsoft’s network to Azure SQL Database, which has public network access turned off.',
      'Firewall and access logs, virtual network flow logs, warnings from the web servers, and database audit records go to one Log Analytics workspace.',
    ],
    keyServices: [
      service(
        'Azure Application Gateway (WAF v2)',
        'shield',
        'Ends TLS and blocks bad requests before they reach the web tier.',
        azureIcon('application-gateway')
      ),
      service(
        'Azure Virtual Network & NSGs',
        'hub',
        'A subnet for each tier, each letting in only what it needs.',
        azureIcon('virtual-network')
      ),
      service(
        'Azure NAT Gateway',
        'logout',
        'The way out for updates. Nothing can come in through it.',
        azureIcon('nat-gateway')
      ),
      service(
        'Virtual Machine Scale Set',
        'dns',
        'Runs your application on two to six servers across zones.',
        azureIcon('virtual-machine-scale-set')
      ),
      service(
        'Azure Private Endpoint',
        'lock',
        'Gives the database a private address inside the network.',
        azureIcon('private-endpoint')
      ),
      service(
        'Azure SQL Database',
        'database',
        'The data tier: Entra-only sign-in, copies in several zones, automatic backups.',
        azureIcon('sql-database')
      ),
      service(
        'Microsoft Entra ID',
        'badge',
        'Signs the servers in to Key Vault and Azure SQL with no password.',
        azureIcon('entra-id')
      ),
      service(
        'Azure Key Vault',
        'key',
        'Holds the TLS certificate and the secrets, open to two subnets only.',
        azureIcon('key-vault')
      ),
      service(
        'Azure Monitor & Log Analytics',
        'monitoring',
        'Firewall, network, server and database logs in one place.',
        azureIcon('log-analytics')
      ),
    ],
    practices: [
      'Run the WAF in Prevention mode, with bot protection and a rate limit.',
      'End the rule list of every subnet with an explicit deny.',
      'Turn off public network access on Azure SQL, and open the Key Vault firewall to the web and ingress subnets only.',
      'Use Managed Identities, not passwords, from the web tier to Azure SQL and Key Vault.',
      'Give the web tier a NAT gateway for its way out: new virtual networks no longer have one by default.',
      'Send firewall, flow and database audit logs to one workspace, and set how long to keep them.',
    ],
    outcome: [
      'A two-tier application whose database has no public address, with a filter at every step on the way in and no password between its services.',
      'One Terraform file that builds all of it, for about $1,220 a month at list price in East US 2.',
    ],
    overview: `
      <h2>Architecture Overview</h2>
      <p>The <strong>Secure 2-Tier Application on Azure</strong> pattern isolates public web ingress from private relational data inside a single Resource Group and Virtual Network. All incoming traffic enters through <strong>Azure Application Gateway with WAF v2</strong>, traverses a segmented <strong>Web Subnet</strong> and <strong>Database Subnet</strong> guarded by dedicated <strong>Network Security Groups (NSGs)</strong>, and reaches <strong>Azure SQL Database</strong> exclusively through an <strong>Azure Private Endpoint</strong>.</p>
      <h3>Around it</h3>
      <ul>
        <li><strong>Microsoft Entra ID:</strong> Assigns Managed Identities to the web tier and the gateway, so no password for Azure sits in the application’s code.</li>
        <li><strong>Azure Key Vault:</strong> Holds the TLS certificate for Application Gateway and the secrets of the web tier.</li>
        <li><strong>Log Analytics Workspace:</strong> Collects what the firewall blocked, the virtual network’s flow logs, and the database’s audit records, so one query covers them all.</li>
        <li><strong>NAT Gateway:</strong> Gives the web servers a way out for updates. No request from a user goes through it.</li>
      </ul>
    `,
    landingZonePreset: 'secure-2-tier',
    interactiveLabId: 'terraform-validate-walkthrough',
    whenNotToUse: [
      'A small test or a site with few visitors: about $470 a month goes to the gateway before the first request, more than the servers cost.',
      'An application that can run on Azure App Service. You would have no servers to patch, and App Service can reach the same private database.',
      'A service that has to survive the loss of a whole region. This design lives in one.',
    ],
    finopsCostTraps: [
      costTrap(
        'Application Gateway v2 Capacity Units',
        'It costs $0.36 an hour, about $263 a month, before any traffic, and each instance you keep ready adds 10 capacity units, about $105 a month.',
        'Set the minimum capacity to 0 in test copies. The hourly price stays, so delete the ones nobody uses.',
        'https://azure.microsoft.com/en-us/pricing/details/application-gateway/'
      ),
      costTrap(
        'Private endpoint data',
        'Every GB costs $0.01 on its way in and $0.01 on its way out, on top of the hourly price, so a nightly full export adds up.',
        'Export only what changed, or use Azure SQL’s own backups in place of an export.',
        'https://azure.microsoft.com/en-us/pricing/details/private-link/'
      ),
      costTrap(
        'Traffic analytics',
        'It has no free allowance: $2.30 for each GB of flow logs it reads every 60 minutes, and $3.50 every 10.',
        'Keep it at 60 minutes, and check the size of the flow logs in the first week.',
        'https://azure.microsoft.com/en-us/pricing/details/network-watcher/'
      ),
    ],
    tags: ['Two-Tier', 'WAF', 'Private Link', 'Zero Trust', 'Azure SQL'],
  },
  'enterprise-hub-spoke-landing-zone': {
    title: 'Enterprise Hub-and-Spoke Landing Zone',
    category: 'Networking',
    complexity: 'Level 400',
    description:
      'Reference architecture for centralized connectivity, policy-driven segmentation, and shared security services across enterprise subscriptions.',
    promise:
      'One hub network with Azure Firewall, a gateway and private DNS, a spoke network for each workload, and the same policies on every subscription.',
    estimatedCost: 'About $1,680 a month',
    landingZonePreset: 'enterprise-default',
    interactiveLabId: 'terraform-validate-walkthrough',
    whenNotToUse: [
      'One workload on its own. The firewall alone costs $288 to $1,278 a month before any traffic, and one team can work well in one virtual network.',
      'A site that never talks to another network, in Azure or on-premises. The hub would have nothing to connect.',
    ],
    finopsCostTraps: [
      costTrap(
        'Azure Firewall tiers',
        'It is billed every hour, used or not: about $912 a month for Standard and $1,278 for Premium, plus $0.016 for each GB.',
        'Basic costs about $288 a month, plus $0.065 for each GB, and is enough for a small hub.',
        'https://azure.microsoft.com/en-us/pricing/details/azure-firewall/'
      ),
      costTrap(
        'Traffic between spokes',
        'Every GB between peered networks costs $0.01 on its way out and $0.01 on its way in, and spoke to spoke crosses two peerings.',
        'Keep services that talk all day in the same spoke.',
        'https://azure.microsoft.com/en-us/pricing/details/virtual-network/'
      ),
    ],
    howItWorks: [
      'Traffic from your own network and its branches arrives at an ExpressRoute or VPN gateway in the hub, and a route table hands it to the firewall.',
      'Azure Firewall in the hub inspects the traffic between spokes and the traffic to the internet, and refuses what no rule allows.',
      'Each spoke is peered to the hub and uses its gateway. A user-defined route sends 0.0.0.0/0 to the firewall, and routes from the gateway are switched off so that nothing goes around it.',
      'Private DNS zones are linked to the hub, and the spokes use the inbound endpoint of the hub’s DNS Private Resolver as their DNS server.',
      'Azure Policy at the management group refuses regions you do not use, and reports subnets without an NSG and services without diagnostic settings.',
    ],
    keyServices: [
      service(
        'Azure Virtual Network & Peering',
        'hub',
        'A hub and two spokes. No spoke is joined to another one.',
        azureIcon('virtual-network')
      ),
      service(
        'VPN or ExpressRoute gateway',
        'vpn_lock',
        'The door between your own network and Azure, shared by all spokes.',
        azureIcon('virtual-network-gateways')
      ),
      service(
        'Azure Firewall Premium',
        'security',
        'Filters by site name, blocks known attacks, and refuses the rest.',
        azureIcon('firewalls')
      ),
      service(
        'Route tables & NSGs',
        'alt_route',
        'Make the firewall the only way out, and check again at each subnet.',
        azureIcon('route-tables')
      ),
      service(
        'Azure DNS Private Resolver',
        'dns',
        'Answers private names for the spokes and for your own network.',
        azureIcon('dns-private-resolver')
      ),
      service(
        'Azure Private DNS zones',
        'travel_explore',
        'Hold the private addresses of services behind a private endpoint.',
        azureIcon('dns-zones')
      ),
      service(
        'Management group & Azure Policy',
        'policy',
        'One set of rules that every subscription in the group inherits.',
        azureIcon('policy')
      ),
      service(
        'Azure Monitor & Log Analytics',
        'monitoring',
        'Keeps what the firewall and the gateway report.',
        azureIcon('log-analytics')
      ),
    ],
    practices: [
      'Place connectivity resources in a subscription of their own, separate from the workloads.',
      'Send everything that leaves a spoke through the hub firewall with a user-defined route, and switch off gateway routes in the spoke.',
      'Give the gateway subnet a route for each spoke too, or traffic from your own network goes around the firewall.',
      'Let the firewall refuse by default, and allow internet sites by name.',
      'Begin with a few policies, and look at what they report before you let more of them refuse.',
      'For more than a few spokes, use Azure Verified Modules in Terraform in place of copying the block.',
    ],
    outcome: [
      'A network where every new spoke gets the same firewall, the same private names and the same policies from its first day.',
      'One Terraform file that builds the hub and two empty spokes, for about $1,680 a month at list price in East US 2.',
    ],
    overview: `
      <h2>Architecture Overview</h2>
      <p>The <strong>Enterprise Hub-and-Spoke Landing Zone</strong> keeps the gateway, the firewall and private DNS in one hub network, and puts each workload in a spoke network in a subscription of its own.</p>
      <h3>Around it</h3>
      <ul>
        <li><strong>Management group:</strong> Sits above the subscriptions, so a policy is assigned once and counts for all of them.</li>
        <li><strong>Workloads:</strong> Not part of this design. Each spoke is an empty subnet, ready for one.</li>
        <li><strong>Log Analytics Workspace:</strong> Collects what the firewall allowed and refused, and the events of the gateway.</li>
      </ul>
    `,
    tags: ['Landing Zone', 'Hub-and-Spoke', 'Azure Firewall', 'Azure Policy'],
  },
  'azure-vmware-estate-migration': {
    title: 'Azure VMware Estate Migration',
    category: 'Migration',
    complexity: 'Level 200',
    description:
      'Phased migration of VMware and Hyper-V machines to Azure virtual machines, with dependency mapping, test runs and backup.',
    promise:
      'Move servers from vSphere or Hyper-V to Azure in waves: find what belongs together, size it from real use, copy it while it runs, and test it before the cutover.',
    estimatedCost: 'About $2,150 a month',
    howItWorks: [
      'An appliance next to your servers collects the inventory, the use of processor, memory and disks, and the TCP connections between machines.',
      'Group the machines that depend on each other into migration waves, check that Azure can run them, and choose sizes from their measured use.',
      'Replicate wave 1 non-production workloads with Azure Catalyst, through its appliance for VMware or its provider for Hyper-V, and test them in an isolated VNet.',
      'At each planned cutover the old machines are shut down and the new ones start. Update the DNS records and the NSG rules in the same window.',
      'Turn on Azure Backup and Azure Monitor for each machine after the cutover. Microsoft Defender for Cloud already covers the subscription.',
    ],
    keyServices: [
      service(
        'Azure Catalyst (formerly Azure Migrate)',
        'cloud_sync',
        'Finds the servers, maps their connections, and copies them to Azure.',
        azureIcon('azure-migrate')
      ),
      service(
        'Azure Virtual Network & NSGs',
        'hub',
        'A closed network for tests, and the network the servers end up in.',
        azureIcon('virtual-network')
      ),
      service(
        'Azure Virtual Machines',
        'dns',
        'Where the servers run after the move, sized from their measured use.',
        azureIcon('virtual-machine')
      ),
      service(
        'Azure Private DNS',
        'travel_explore',
        'Points each name at the new address when a server moves.',
        azureIcon('dns-zones')
      ),
      service(
        'Azure Recovery Services vault',
        'backup',
        'Nightly backups, protected from early deletion, with a copy in a second region.',
        azureIcon('recovery-services-vaults')
      ),
      service(
        'Azure Monitor & Log Analytics',
        'monitoring',
        'Errors, sign-ins and use of every moved server in one place.',
        azureIcon('log-analytics')
      ),
      service(
        'Microsoft Defender for Cloud',
        'shield',
        'Watches the moved servers for attacks and weak settings.',
        azureIcon('azure-defender')
      ),
    ],
    practices: [
      'Size each server from its measured use at the 95th percentile, not from what it was given on-premises.',
      'Keep an application and its database in the same wave, so that they are never far apart.',
      'Test every server in a closed network first, and delete the copies afterwards.',
      'Keep the old servers, switched off, until the new ones have proven themselves.',
      'Use the Windows Server and SQL Server licenses you already own, with Azure Hybrid Benefit.',
    ],
    outcome: [
      'Servers that run in Azure at the size they need, moved in tested groups, with backup, monitoring and protection switched on.',
      'One Terraform file that builds the place they move to. It does not do the move: you start that in Azure Catalyst. With 20 small servers moved, it costs about $2,150 a month at list price in East US 2.',
    ],
    overview: `
      <h2>Architecture Overview</h2>
      <p>This pattern measures the servers you have, groups them into waves, and copies each wave to Azure while the originals keep running. The downtime is the cutover itself.</p>
      <h3>Around it</h3>
      <ul>
        <li><strong>The Terraform:</strong> Builds the landing target only: the two networks, DNS, backup, monitoring and Defender. Azure Catalyst does the copying, and the moved servers stay outside the file.</li>
        <li><strong>The link to your own network:</strong> Not part of this design. Use the VPN, ExpressRoute or hub you have.</li>
        <li><strong>NAT Gateway:</strong> Gives the moved servers a way out for updates and agents. Nothing can come in through it.</li>
      </ul>
    `,
    interactiveLabId: 'landing-zone-builder-output',
    whenNotToUse: [
      'A new application. Build it on containers or serverless from the start, with nothing to migrate.',
      'Estates that must keep vSphere as it is. Azure VMware Solution runs it in Azure without changing the machines, at the price of whole hosts.',
    ],
    finopsCostTraps: [
      costTrap(
        'Machines copied at their old size',
        'A machine moved with the CPU and memory it had on-premises is billed for all of it, used or not.',
        'Size each one from its measured use before the wave, and buy reservations only once the sizes have settled.'
      ),
      costTrap(
        'A gateway bought too early',
        'An ExpressRoute gateway and its circuit are billed from the day they exist, often long before the first machine moves.',
        'Order them for the date of the first wave, start on a small gateway, and resize it when the copying needs more.'
      ),
    ],
    tags: ['Migration', 'VMware', 'Right-Sizing', 'Hybrid'],
  },
  'finops-guardrails-azure': {
    title: 'FinOps Guardrails for Azure Subscriptions',
    category: 'FinOps',
    complexity: 'Level 300',
    description:
      'Policy and budget-control pattern with Cost Management exports, Azure Policy enforcement, and automated anomaly alerts.',
    promise:
      'Continuous cost governance across Azure subscriptions using mandatory cost-center tags, scheduled FOCUS exports, and anomaly alerts.',
    howItWorks: [
      'Azure Policy requires environment, owner, and cost-center tags on every resource group at creation time, and copies them to resources that lack them.',
      'A daily Cost Management export writes actual and amortized costs, together in the FOCUS format, to an Azure Storage account.',
      'Subscription and resource-group budgets compare actual and forecasted spend with a monthly amount, and email the leads and finance.',
      'Anomaly detection compares each day with the last 60, and emails the same people a day or two later when it does not fit.',
      'Advisor recommendations flag underused virtual machines and unattached disks for review.',
    ],
    keyServices: [
      service(
        'Azure Policy',
        'policy',
        'Refuses resource groups without the three tags, and copies the tags to what is inside them.',
        azureIcon('policy')
      ),
      service(
        'Cost Management exports',
        'download',
        'Writes the month’s costs to a file every day, in the FOCUS format.',
        azureIcon('cost-export')
      ),
      service(
        'Azure Storage',
        'database',
        'Holds the cost files for your reports, closed to every network you did not name.',
        azureIcon('storage-accounts')
      ),
      service(
        'Cost Management budgets',
        'savings',
        'Email people at 50%, 80% and 100% spent, and when the forecast reaches 100%.',
        azureIcon('cost-budgets')
      ),
      service(
        'Cost anomaly alerts',
        'notifications',
        'Email people about a day that does not look like the last 60.',
        azureIcon('cost-alerts')
      ),
      service(
        'Azure Advisor',
        'lightbulb',
        'Lists underused machines and disks that nothing uses.',
        azureIcon('advisor')
      ),
    ],
    practices: [
      'Export amortized cost data daily rather than relying on manual portal CSV downloads.',
      'Configure budget alerts at 50%, 80%, and 100% of actual spend plus 100% forecasted spend.',
      'In a sandbox subscription, list the virtual machine sizes people may use, and let Azure Policy refuse the rest.',
      'Look at what the tag rules would refuse before you let them refuse it, in any subscription that is already in use.',
    ],
    outcome: [
      'Gives engineering and finance teams consistent tag attribution and anomaly alerts before the invoice arrives.',
      'One Terraform file that builds all of it but the FOCUS export, which you make in the portal. The guardrails themselves cost next to nothing.',
    ],
    overview: `
      <h2>Architecture Overview</h2>
      <p>Automated FinOps guardrails combine preventive Azure Policy definitions with daily FOCUS cost exports and budget alerting.</p>
    `,
    interactiveLabId: 'terraform-validate-walkthrough',
    whenNotToUse: [
      'A sandbox or a hackathon. Rules that refuse untagged resources slow people down, and the spend is small.',
      'A company where nobody owns the exceptions. A policy with no one to ask only teaches people to work around it.',
      'A pay-as-you-go subscription bought online under the Microsoft Online Services Program. It cannot export costs in the FOCUS format.',
    ],
    finopsCostTraps: [
      costTrap(
        'Extra copies of the cost exports',
        'Geo-redundant storage costs more for every GB, and Cost Management can export the same files again.',
        'Use locally redundant storage, and let a lifecycle rule move old files to the cool tier.'
      ),
      costTrap(
        'Logs nobody reads',
        'Log Analytics costs $2.30 for each GB in East US and $2.76 in East US 2, after 5 free GB a month.',
        'Send only the logs that somebody uses, and put chatty tables on the Basic plan.',
        'https://azure.microsoft.com/en-us/pricing/details/monitor/'
      ),
    ],
    tags: ['FinOps', 'Governance', 'Azure Policy', 'FOCUS'],
  },
  'global-data-tier-cosmos-sql': {
    title: 'Global Data Tier with Cosmos DB + SQL',
    category: 'Database',
    complexity: 'Level 400',
    description:
      'Multi-region data architecture combining Cosmos DB and Azure SQL with geo-replication and tunable consistency.',
    promise:
      'Fast reads and writes near the user with Cosmos DB in two regions, and Azure SQL with a copy in the second region that is ready to take over.',
    estimatedCost: 'About $1,370 a month',
    howItWorks: [
      'Users connect to Azure Front Door, which sends each of them to the region that answers fastest.',
      'High-throughput operational documents and session state are read and written locally through an Azure Cosmos DB account with multi-region writes enabled.',
      'Relational financial transactions commit to the primary Azure SQL Database and replicate asynchronously to a paired secondary region through a failover group.',
      'Private Endpoints in the virtual network of each region give Cosmos DB and both SQL servers a private address, so the app in region 2 can also write to the primary in region 1. Neither service has a public one.',
      'In a regional outage, Front Door shifts traffic and operators start the SQL failover, which typically completes in under 60 seconds.',
    ],
    keyServices: [
      service(
        'Azure Front Door',
        'public',
        'One address for the world. Sends each user to the fastest healthy region.',
        azureIcon('front-doors')
      ),
      service(
        'Azure App Service',
        'web',
        'Runs the same application in both regions, open to Front Door only.',
        azureIcon('app-services')
      ),
      service(
        'Azure Virtual Network & NSGs',
        'hub',
        'A network in each region, with a subnet for the app and one for the databases.',
        azureIcon('virtual-network')
      ),
      service(
        'Azure Private Endpoint',
        'lock',
        'Gives every data service a private address inside each network.',
        azureIcon('private-endpoint')
      ),
      service(
        'Azure Cosmos DB',
        'database',
        'Documents and session state, read and written in both regions.',
        azureIcon('azure-cosmos-db')
      ),
      service(
        'Azure SQL Database',
        'table_chart',
        'Relational data, with one primary and a copy you can read in region 2.',
        azureIcon('sql-database')
      ),
      service(
        'Azure SQL failover group',
        'sync_alt',
        'Two names that stay the same when the primary moves to the other region.',
        azureIcon('sql-database')
      ),
    ],
    practices: [
      'Use Session consistency with multi-region writes, let each app use Cosmos DB in its own region, and carry the session token with the user.',
      'Test regional failover drills regularly through the failover group’s listener endpoints.',
      'Give each region its own private DNS zones, and an endpoint to both SQL servers.',
    ],
    outcome: [
      'Two regions that both serve users, and no public address on either database. Once a person starts it, the SQL failover typically takes less than a minute and can lose the last writes.',
      'One Terraform file that builds all of it. It costs about $1,370 a month at list price for a small example in East US 2 and Central US.',
    ],
    overview: `
      <h2>Architecture Overview</h2>
      <p>Pairs <strong>Azure Cosmos DB</strong>, which takes writes in both regions, with <strong>Azure SQL Database</strong>, which has one primary and a copy in the second region. The apps reach both over private endpoints in their own network.</p>
      <h3>When a region is lost</h3>
      <ul>
        <li><strong>Front Door</strong> stops sending users to it, by itself.</li>
        <li><strong>Cosmos DB</strong> carries on in the other region, with no failover to start.</li>
        <li><strong>Azure SQL</strong> waits for a person to start the failover, because the last writes can be lost.</li>
      </ul>
    `,
    interactiveLabId: 'terraform-validate-walkthrough',
    whenNotToUse: [
      'One region with moderate traffic. A single Azure SQL database costs far less and is easier to reason about.',
      'Data that must be updated in one transaction across regions. No multi-region database gives you that without waiting on the distance.',
    ],
    finopsCostTraps: [
      costTrap(
        'Every region is paid for',
        'Cosmos DB with several write regions costs $0.016 an hour for each 100 RU/s of autoscale, in each region. The maximum you set decides the bill’s ceiling.',
        'Set the maximum from the traffic you measured, and add a write region only where users write.',
        'https://azure.microsoft.com/en-us/pricing/details/cosmos-db/autoscale-provisioned/'
      ),
      costTrap(
        'The second SQL database',
        'The traffic of geo-replication is free, but the secondary is billed for its own compute, license and storage, all day.',
        'Use the secondary for reports and other reads, so it earns its price. If nobody reads it, make it a standby replica, which has no license cost.',
        'https://azure.microsoft.com/en-us/pricing/details/azure-sql-database/single/'
      ),
    ],
    tags: ['Database', 'Multi-Region', 'High Availability', 'DR'],
  },
  'zero-trust-identity-control-plane': {
    title: 'Zero Trust Identity Control Plane',
    category: 'Security',
    complexity: 'Level 300',
    description:
      'Identity-first architecture using Entra ID, Conditional Access, PIM, and Defender for Cloud to enforce least privilege at scale.',
    promise:
      'Identity-as-the-perimeter control plane enforcing phishing-resistant MFA, just-in-time Privileged Identity Management, and workload identities.',
    estimatedCost: 'About $540 a month',
    howItWorks: [
      'Every human sign-in, except two monitored emergency accounts, is evaluated by Microsoft Entra Conditional Access for device compliance, sign-in risk, and phishing-resistant MFA.',
      'Outside the two emergency accounts nobody holds a standing privileged role; operators activate time-bound roles through Privileged Identity Management (PIM) with approval and audit logging.',
      'CI/CD workflows and cloud services authenticate via Workload Identity Federation (OIDC) and Managed Identities with zero stored client secrets.',
      'Microsoft Defender for Cloud assesses subscription posture, and its Resource Manager plan alerts on suspicious control-plane activity.',
      'Entra sign-in, audit, and PIM activation logs stream to Microsoft Sentinel / Log Analytics for correlation.',
    ],
    keyServices: [
      service(
        'Microsoft Entra Conditional Access',
        'verified_user',
        'Checks the sign-in method, the device and the risk each time somebody signs in.',
        azureIcon('conditional-access')
      ),
      service(
        'Emergency access accounts',
        'emergency',
        'Two accounts no policy can lock out. Every use raises an alert.',
        azureIcon('alerts')
      ),
      service(
        'Privileged Identity Management (PIM)',
        'admin_panel_settings',
        'Hands out Azure and Microsoft Entra roles on request, after an approval, for a few hours.',
        azureIcon('entra-privileged-identity-management')
      ),
      service(
        'Workload identity federation',
        'link',
        'Signs the pipeline in with a token from its own provider, so it stores no secret.',
        azureIcon('app-registrations')
      ),
      service(
        'Azure App Service',
        'web',
        'The example workload. It reads its secret with a managed identity.',
        azureIcon('app-services')
      ),
      service(
        'Azure Key Vault',
        'key',
        'Keeps the secrets that an identity cannot replace, for that workload only.',
        azureIcon('key-vault')
      ),
      service(
        'Microsoft Defender for Cloud',
        'security',
        'Checks how the subscription is set up, and alerts on suspicious management of it.',
        azureIcon('azure-defender')
      ),
      service(
        'Azure Monitor & Log Analytics',
        'monitoring',
        'Keeps the sign-in, audit and role logs for 90 days.',
        azureIcon('log-analytics')
      ),
      service(
        'Microsoft Sentinel',
        'radar',
        'Shows Defender’s alerts next to the sign-ins behind them.',
        azureIcon('azure-sentinel')
      ),
    ],
    practices: [
      'Replace all long-lived service principal client secrets with OIDC Workload Identity Federation.',
      'Require phishing-resistant MFA at every sign-in, so a role is only ever asked for from a strong session. To ask again at each request, add a Conditional Access authentication context in PIM.',
      'Start every Conditional Access policy in report-only mode, and switch it on once the sign-in logs show who it would stop.',
      'Maintain two emergency break-glass accounts excluded from Conditional Access and monitored with high-severity alerts.',
    ],
    outcome: [
      'Leaves two monitored emergency accounts as the only standing admins, no stored secrets in pipelines, and a record of every elevation.',
      'One Terraform file for the policies, roles, pipeline sign-in and logs, for about $540 a month with 50 people. $500 of that is their licenses.',
    ],
    overview: `
      <h2>Architecture Overview</h2>
      <p>Establishes an identity-first Zero Trust perimeter across human administrators and automated workloads.</p>
    `,
    interactiveLabId: 'terraform-validate-walkthrough',
    whenNotToUse: [
      'A company with no Microsoft Entra ID P2 licenses, or with nobody to approve an elevation. The approvals would only wait.',
      'Old systems that can sign in only with a stored password. Isolate those, and move them first.',
      'A company whose devices are neither managed by Microsoft Intune nor joined to its own Active Directory. The device policy would refuse everyone.',
    ],
    finopsCostTraps: [
      costTrap(
        'Sign-in logs in Microsoft Sentinel',
        'Background sign-ins, by apps for people and by apps for themselves, can take 5 to 10 times the space of the sign-ins people make, and each GB is billed.',
        'Keep the logs your alert rules read in the analytics tier, and the rest in the cheaper data lake tier.'
      ),
      costTrap(
        'Licenses for everyone',
        'This design checks the risk of every sign-in, which is a Microsoft Entra ID P2 feature. So everybody who signs in needs that license, and it is most of the cost.',
        'Keep the risk policy and the privileged roles to fewer people, and give the others P1. Look first whether your Microsoft 365 plan includes either.'
      ),
    ],
    tags: ['Zero Trust', 'Entra ID', 'PIM', 'Security'],
  },
  'event-driven-serverless-mesh': {
    title: 'Event-Driven Serverless Integration Mesh',
    category: 'Serverless',
    complexity: 'Level 200',
    description:
      'Serverless integration pattern based on Event Grid, Functions, and Service Bus for near real-time distributed workflows.',
    promise:
      'Apps that do not know each other: Azure Event Grid routes the news, Service Bus keeps the work, and Azure Functions run only when there is something to do.',
    estimatedCost: 'About $40 a month',
    howItWorks: [
      'Domain producers and Azure resource events publish lightweight notifications to Azure Event Grid topics.',
      'Event Grid filters and fans out events to subscribers based on event type and subject prefix.',
      'High-value transactional commands land in Azure Service Bus queues with dead-lettering and duplicate detection.',
      'Azure Functions on Flex Consumption scale out automatically to process messages using Managed Identity authentication.',
      'Application Insights follows a request across queues and functions, and across Event Grid when events are CloudEvents that carry a traceparent.',
    ],
    keyServices: [
      service(
        'Azure Event Grid',
        'bolt',
        'Hands each event to every subscriber whose filter fits.',
        azureIcon('event-grid-topics')
      ),
      service(
        'Azure Service Bus',
        'swap_horiz',
        'Holds commands until they are done, on the Standard tier.',
        azureIcon('service-bus')
      ),
      service(
        'Azure Functions',
        'functions',
        'Two apps that run your code when there is work, and sleep when there is not.',
        azureIcon('function-apps')
      ),
      service(
        'Application Insights',
        'insights',
        'Follows one request from the publisher to the last function.',
        azureIcon('application-insights')
      ),
      service(
        'Azure Monitor alert',
        'notifications_active',
        'Sends an email at the first dead letter.',
        azureIcon('alerts')
      ),
      service(
        'Azure Storage account',
        'inventory_2',
        'Holds the functions’ code and the events that nobody took.',
        azureIcon('storage-accounts')
      ),
    ],
    practices: [
      'Use Service Bus for work that must wait until it is done, and Event Grid for news. Both can deliver twice, so write handlers that allow for it.',
      'Set an alert on the dead-letter queue, and keep the events that Event Grid could not deliver in a storage container.',
      'Use managed identity for Service Bus triggers (`__fullyQualifiedNamespace`). Event Grid calls its trigger with a system key.',
    ],
    outcome: [
      'Apps and functions that can be changed, scaled and stopped one at a time. What fails is kept and not lost, and the only key between them is the one Event Grid uses to call its function.',
      'One Terraform file that builds all of it, for about $40 a month at list price in East US 2 with a million events. The base price of Service Bus is $10 of that, and the rest follows your traffic.',
    ],
    overview: `
      <h2>Architecture Overview</h2>
      <p><strong>Azure Event Grid</strong> tells every subscriber what happened. <strong>Azure Service Bus</strong> holds the work that must not be lost. Two <strong>Azure Functions</strong> apps do the rest, and stop when there is nothing to do.</p>
      <h3>Standard or Premium</h3>
      <p>This design runs on Service Bus Standard, which has queues, dead letters, duplicate detection and sign-in without keys. Take Premium, at about $677 a month for each messaging unit, when you need a private endpoint, messages over 256 KB, or capacity that is yours alone.</p>
    `,
    interactiveLabId: 'terraform-validate-walkthrough',
    whenNotToUse: [
      'A caller that needs the answer in the same breath. Events are for work that can finish a moment later.',
      'One application with a small queue of its own. A queue inside it is simpler to run than a mesh around it.',
      'Services that may not have a public address. This design has no virtual network, and closing the queue needs Service Bus Premium.',
    ],
    finopsCostTraps: [
      costTrap(
        'Service Bus Premium you do not need',
        'A messaging unit costs about $677 a month, busy or not.',
        'This design uses Standard. Move to Premium only for a private endpoint, messages over 256 KB, or capacity that is yours alone.',
        'https://azure.microsoft.com/en-us/pricing/details/service-bus/'
      ),
      costTrap(
        'Retries that never stop',
        'Event Grid tries a failing receiver up to 30 times in 24 hours, and each try is an operation you pay for.',
        'Lower the number of tries, send what fails to a dead-letter container, and alert on it.'
      ),
    ],
    tags: ['Serverless', 'Event-Driven', 'Service Bus', 'Event Grid'],
  },
};

export const awsArchitectures = {
  'global-load-balancing': {
    title: 'Global Load Balancing',
    category: 'Networking',
    complexity: 'Level 300',
    description:
      'High-availability routing with Global Accelerator, Route 53 and regional load balancers, with health checks and failover between regions.',
    promise:
      'Active-active traffic across regions through one pair of static addresses, with AWS Global Accelerator in front of regional Application Load Balancers.',
    estimatedCost: 'About $240 a month',
    howItWorks: [
      'Amazon Route 53 resolves the domain to Global Accelerator’s static anycast addresses through an alias record.',
      'Global Accelerator uses each Application Load Balancer’s own health checks to follow the health of its region.',
      'Traffic enters at an edge location near the user and travels over the AWS network to the nearest healthy region.',
      'AWS WAF checks each request. The load balancer of the region ends the TLS connection and passes the request to a healthy server in one of two Availability Zones.',
      'If a region fails, Global Accelerator sends new connections to the next healthy region. Connections that are already open are not moved.',
    ],
    keyServices: [
      service(
        'Amazon Route 53',
        'public',
        'Points the domain at the accelerator with an alias record.',
        awsIcon('route-53')
      ),
      service(
        'AWS Global Accelerator',
        'speed',
        'Gives two fixed addresses, and sends new connections away from a region that fails.',
        awsIcon('global-accelerator')
      ),
      service(
        'AWS WAF',
        'security',
        'Blocks known attacks, and addresses that ask too often, in both regions.',
        awsIcon('waf')
      ),
      service(
        'Application Load Balancer (ALB)',
        'hub',
        'Ends TLS and spreads the requests over the healthy servers of its region.',
        awsIcon('application-load-balancer')
      ),
      service(
        'Amazon VPC',
        'lan',
        'A private network in each region, where nothing has a public address.',
        awsIcon('vpc')
      ),
      service(
        'Amazon EC2 Auto Scaling',
        'dynamic_feed',
        'Runs two to six servers in each region, and replaces the ones that stop answering.',
        awsIcon('ec2-auto-scaling')
      ),
    ],
    practices: [
      'Point each load balancer’s health check at a page that tests the application, not only its port.',
      'Keep no sessions on a server, and make sure both regions can reach the data. This design holds none.',
      'Leave each region enough room to carry all users until it has added servers.',
      'Build both regions from the same Terraform lines, and update one of them first.',
    ],
    outcome: [
      'Users everywhere get the same two addresses, and new connections leave a failed region by themselves. AWS says the accelerator can notice an unhealthy endpoint and stop using it in less than a minute. Measure it with your own application.',
      'One Terraform file that builds all of it. It costs about $240 a month at list price for a small example in N. Virginia and Oregon.',
    ],
    overview: `
      <h2>Architecture Overview</h2>
      <p>Two AWS Regions run the same application, and both serve users all the time. <strong>AWS Global Accelerator</strong> brings each user to the nearest healthy region, and an <strong>Application Load Balancer</strong> spreads the requests within it.</p>
      <h3>When something fails</h3>
      <ul>
        <li><strong>A server:</strong> the load balancer stops using it, and Auto Scaling replaces it.</li>
        <li><strong>An Availability Zone:</strong> the servers in the other zone carry on.</li>
        <li><strong>A region:</strong> the accelerator sends new connections to the other one, which adds servers when it gets busy.</li>
      </ul>
    `,
    interactiveLabId: 'aws-transit-gateway-walkthrough',
    whenNotToUse: [
      'Users in one country or one region. A second region doubles the servers and helps nobody.',
      'A static website. CloudFront serves it worldwide with no load balancer behind it.',
    ],
    finopsCostTraps: [
      costTrap(
        'Global Accelerator’s own traffic price',
        'It costs $0.025 an hour, plus $0.007 to $0.105 for each GB, by the distance, on top of the normal price of traffic.',
        'Check where your users are first. Latency routing in Route 53 is cheaper where a slower failover is fine.',
        'https://aws.amazon.com/global-accelerator/pricing/'
      ),
      costTrap(
        'Connections opened for one request',
        'Load balancers bill new connections too, so clients that open one for each request raise the bill.',
        'Keep connections open between requests, and use HTTP/2.'
      ),
    ],
    tags: ['High Availability', 'Networking', 'Global'],
  },
  'multi-region-dr': {
    title: 'Multi-Region DR',
    category: 'Disaster Recovery',
    complexity: 'Level 400',
    description:
      'A small standby region with a live copy of the data, using Aurora Global Database and S3 Cross-Region Replication.',
    promise:
      'A second region that is small and already running, with a database copy that is typically less than a second behind and the files copied across. A person starts the takeover.',
    estimatedCost: 'About $450 a month',
    howItWorks: [
      'On a normal day Amazon Route 53 sends all users to the primary region, where the application reads and writes in the Aurora primary cluster.',
      'Aurora Global Database copies every change to the cluster in the standby region, typically in less than a second.',
      'Amazon S3 Cross-Region Replication copies new files to the bucket in the standby region, a little later than they were written.',
      'The standby region runs all the time at a small size: one server and a small database, from the same Terraform file. It grows when users arrive.',
      'When the primary region stops answering, Route 53 sends users to the standby by itself. They can only read there until a person promotes the standby database.',
    ],
    keyServices: [
      service(
        'Amazon Route 53',
        'public',
        'Checks the primary region, and sends users to the standby when it stops answering.',
        awsIcon('route-53')
      ),
      service(
        'Application Load Balancer (ALB)',
        'hub',
        'The way into each region. Ends TLS and leaves out servers that do not answer.',
        awsIcon('application-load-balancer')
      ),
      service(
        'Amazon EC2 Auto Scaling',
        'dynamic_feed',
        'Runs two servers in the primary region and one in the standby, and adds more on demand.',
        awsIcon('ec2-auto-scaling')
      ),
      service(
        'Amazon Aurora Global Database',
        'database',
        'Copies the database to the standby region, where it can be read, and promoted by a person.',
        awsIcon('aurora')
      ),
      service(
        'Amazon S3 Cross-Region Replication',
        'cloud_sync',
        'Copies new files to the standby region, one way, the encrypted ones too.',
        awsIcon('s3')
      ),
      service(
        'Amazon VPC',
        'lan',
        'A separate network in each region, with a layer for each part of the application.',
        awsIcon('vpc')
      ),
      service(
        'AWS Key Management Service (KMS)',
        'key',
        'A key in each region, so the copies can be opened when the primary region is gone.',
        awsIcon('key-management-service')
      ),
      service(
        'Amazon CloudWatch',
        'notifications_active',
        'Emails a person when the copy is late or when users arrive in the standby region.',
        awsIcon('cloudwatch')
      ),
    ],
    practices: [
      'Watch how far the copy is behind (`AuroraGlobalDBReplicationLag`), with an alarm in the standby region.',
      'Decide who may start a failover, and write the commands down outside the primary region.',
      'Practice the failover a few times a year and write down the times. Until you have, you do not know your recovery time.',
      'Turn on S3 Replication Time Control when you need a promised time for the copy of a file.',
    ],
    outcome: [
      'A second region with your data already in it, for the day the first one is lost. A failover can lose the last writes, and how long it takes depends on the person who starts it and on how fast the standby grows.',
      'One Terraform file that builds all of it. It costs about $450 a month at list price for a small example in N. Virginia and Oregon.',
    ],
    overview: `
      <h2>Architecture Overview</h2>
      <p>This is a <strong>warm standby</strong>: a second region runs a small copy of the whole system, so it can answer at once and has to grow before it can carry everybody. <strong>Aurora Global Database</strong> and <strong>S3 Cross-Region Replication</strong> keep the data there.</p>
      <h3>When the primary region is lost</h3>
      <ul>
        <li><strong>Users</strong> are moved by Route 53, without anybody.</li>
        <li><strong>The database</strong> waits for a person to promote it, because the last writes can be lost.</li>
        <li><strong>The servers</strong> grow with the load. The minimum is for you to raise.</li>
      </ul>
    `,
    interactiveLabId: 'aws-transit-gateway-walkthrough',
    whenNotToUse: [
      'A system that can be down for half a day. A nightly copy in another region is enough, and far cheaper.',
      'Data that the law keeps in one country, when AWS has no second region there.',
    ],
    finopsCostTraps: [
      costTrap(
        'Writes are paid twice',
        'Each write that Aurora copies costs $0.20 a million for every other region, plus the storage there.',
        'Group small writes, and drop indexes nobody uses.',
        'https://aws.amazon.com/rds/aurora/pricing/'
      ),
      costTrap(
        'A second region at full size',
        'Servers that wait at full size cost the same as the ones that work.',
        'Keep the database running there and the servers few, and add more when you fail over. That takes longer, so practice it.'
      ),
    ],
    tags: ['Disaster Recovery', 'Enterprise', 'Compliance'],
  },
  'container-orchestration': {
    title: 'Container Orchestration',
    category: 'Containers',
    complexity: 'Level 300',
    description:
      'Two services on Amazon ECS and AWS Fargate that find each other by name, scale by themselves and have no way out to the internet.',
    promise:
      'Containers without servers to patch: Amazon ECS runs them on AWS Fargate in two zones, each with its own role, and AWS Cloud Map keeps their names.',
    estimatedCost: 'About $160 a month',
    howItWorks: [
      'A pipeline builds the images and pushes them to Amazon ECR, which scans each one. The services run an image by its digest, and pull it through VPC endpoints.',
      'Amazon ECS places the tasks on AWS Fargate, one of each service in each zone. There are no EC2 nodes to manage.',
      'Each task has its own network interface (`awsvpc`) and a least-privilege IAM task role.',
      'ECS Service Connect registers each service in AWS Cloud Map, so the orders tasks reach stock by its name.',
      'Application Auto Scaling adds or removes tasks to follow the requests at the load balancer, the CPU or the memory.',
    ],
    keyServices: [
      service(
        'Amazon ECR',
        'inventory_2',
        'Keeps the images, scans each one, and never lets a tag change.',
        awsIcon('ecr')
      ),
      service(
        'Amazon ECS',
        'deployed_code',
        'Keeps the tasks running, and rolls back a version that does not start.',
        awsIcon('ecs')
      ),
      service(
        'AWS Fargate',
        'memory',
        'Runs each task on its own capacity, with no server to patch.',
        awsIcon('fargate')
      ),
      service(
        'IAM roles for tasks',
        'verified_user',
        'Give each service only the rights it needs.',
        awsIcon('iam-role')
      ),
      service(
        'VPC endpoints',
        'lan',
        'Take the tasks to ECR, logs and secrets without the internet.',
        awsIcon('vpc-endpoints')
      ),
      service(
        'Application Load Balancer',
        'alt_route',
        'Takes HTTPS from the users and shares it between healthy tasks.',
        awsIcon('application-load-balancer')
      ),
      service(
        'AWS Cloud Map',
        'hub',
        'Keeps the names that the services call each other by.',
        awsIcon('cloud-map')
      ),
      service(
        'Application Auto Scaling',
        'speed',
        'Changes the number of tasks to follow the work.',
        awsIcon('application-auto-scaling')
      ),
    ],
    practices: [
      'Pin container images by SHA-256 digest, and run tasks as a user that is not root, on a read-only file system.',
      'Put the tasks in private subnets. Without a NAT gateway, a task that was broken into cannot call out.',
      'Use VPC endpoints for ECR, CloudWatch Logs, Secrets Manager and Service Connect, and the free one for S3. They keep the traffic private. For a small design they are not cheaper than a NAT gateway.',
    ],
    outcome: [
      'Two services that keep running when a task or a zone fails, each with rights of its own, and no host for you to patch.',
      'One Terraform file that builds all of it, for about $160 a month at list price in US East (N. Virginia). The VPC endpoints are $73 of that, busy or not, and the four tasks are $58.',
    ],
    overview: `
      <h2>Architecture Overview</h2>
      <p><strong>Amazon ECS</strong> keeps two services running on <strong>AWS Fargate</strong>, in private subnets of two zones. An <strong>Application Load Balancer</strong> takes the users to the orders service, which calls the stock service by its name.</p>
      <h3>VPC endpoints or a NAT gateway</h3>
      <p>The tasks here have no route to the internet. Five VPC endpoints take them to the AWS services they need, for $73 a month. Two NAT gateways would cost about $66 before any data, and would let every task call any address. Take NAT gateways when your applications have to call services outside AWS.</p>
    `,
    interactiveLabId: 'aws-transit-gateway-walkthrough',
    whenNotToUse: [
      'One small application or a static site. Lightsail, or S3 with CloudFront, is cheaper and has less to look after.',
      'Work that needs GPUs or access to the host. Fargate offers neither.',
    ],
    finopsCostTraps: [
      costTrap(
        'Tasks that are too big',
        'Fargate bills the CPU and memory you ask for, not what the task uses, and every copy repeats the mistake.',
        'Look at the real use in CloudWatch Container Insights, and follow what AWS Compute Optimizer suggests.'
      ),
      costTrap(
        'A VPC endpoint for everything',
        'Each interface endpoint costs $0.01 an hour in every zone, about $15 a month for two zones, used or not.',
        'Add one only for a service that your tasks call, and share the network between applications.',
        'https://aws.amazon.com/privatelink/pricing/'
      ),
      costTrap(
        'Images pulled through the NAT gateway',
        'A NAT gateway costs $0.045 for each GB, and every new task pulls its image.',
        'Reach ECR and S3 through VPC endpoints. The one for S3 is free, and the image layers come through it.',
        'https://aws.amazon.com/vpc/pricing/'
      ),
    ],
    tags: ['Containers', 'Microservices', 'Fargate'],
  },
  'serverless-api': {
    title: 'Serverless API',
    category: 'Serverless',
    complexity: 'Level 200',
    description:
      'An API on API Gateway, Lambda and DynamoDB that runs only when it is called, and is paid for by the request.',
    promise:
      'An HTTP API with no server behind it: Amazon API Gateway checks the token, AWS Lambda does the work, Amazon DynamoDB keeps the data, and nothing runs in between.',
    estimatedCost: 'About $40 a month',
    howItWorks: [
      'Clients call an HTTP API in Amazon API Gateway over HTTPS. It checks their JSON Web Token (JWT) with an authorizer, and holds back requests over the rate you set.',
      'API Gateway invokes the AWS Lambda function of that route. The function keeps no state between calls.',
      'The function reads or writes one item in Amazon DynamoDB, with a role that allows this action on this table only.',
      'DynamoDB Streams can hand each change to another Lambda function, for work that can happen a moment later.',
      'The functions write JSON logs to Amazon CloudWatch, with the time of a cold start. AWS X-Ray keeps a trace for a sample of the calls, from Lambda onwards.',
    ],
    keyServices: [
      service(
        'Amazon API Gateway',
        'api',
        'Checks tokens, limits requests, and sends each one to its function.',
        awsIcon('api-gateway')
      ),
      service(
        'Amazon Cognito',
        'badge',
        'Signs people in, unless you have a sign-in service already.',
        awsIcon('cognito')
      ),
      service(
        'AWS Lambda',
        'bolt',
        'Runs one function for each route, billed by the millisecond.',
        awsIcon('lambda')
      ),
      service(
        'IAM execution role',
        'verified_user',
        'Lets each function do one thing with one table.',
        awsIcon('iam-role')
      ),
      service(
        'Amazon DynamoDB',
        'database',
        'Keeps the data on demand, and can go back to any second of the last 35 days.',
        awsIcon('dynamodb')
      ),
      service(
        'DynamoDB Streams',
        'dynamic_feed',
        'Hands each change to a function that works in the background.',
        awsIcon('dynamodb-streams')
      ),
      service(
        'Amazon CloudWatch',
        'monitoring',
        'Keeps the logs, and emails you about errors.',
        awsIcon('cloudwatch')
      ),
      service(
        'AWS X-Ray',
        'timeline',
        'Shows where a sample of the calls spent their time.',
        awsIcon('x-ray')
      ),
    ],
    practices: [
      'Give each Lambda function its own IAM role, with only the actions it needs on its own DynamoDB table.',
      'Turn on point-in-time recovery for the table, and try a restore before you need one.',
      'Set a rate limit on the API and reserved concurrency on each function. Limits for each caller need the usage plans of a REST API.',
    ],
    outcome: [
      'An API that costs nothing for compute when nobody calls it, and starts more copies by itself when many do, up to a limit you set.',
      'One Terraform file that builds all of it, for about $40 a month at list price in US East (N. Virginia) with five million requests. That is less than a cent for a thousand requests. About half of it is for traces, which you can turn off.',
    ],
    overview: `
      <h2>Architecture Overview</h2>
      <p><strong>Amazon API Gateway</strong> takes the calls and checks who is calling. <strong>AWS Lambda</strong> runs your code for as long as a request takes. <strong>Amazon DynamoDB</strong> keeps the data and tells a second function what changed.</p>
      <h3>HTTP API or REST API</h3>
      <p>This design uses an HTTP API. It checks tokens and limits requests, and costs $1.00 for each million requests in place of $3.50. Take a REST API when you need AWS WAF, limits for each caller, checks on the body of a request, or traces that begin at the gateway.</p>
    `,
    whenNotToUse: [
      'Clients that need a connection that stays open, or data that needs joins and reports. A relational database does that better.',
      'A public API that needs AWS WAF or a limit for each customer. An HTTP API has neither, so take a REST API.',
      'Steady heavy traffic all day. At some point servers with a commitment cost less than paying for each request.',
    ],
    finopsCostTraps: [
      costTrap(
        'REST or HTTP API',
        'A REST API costs $3.50 for each million requests, and an HTTP API $1.00.',
        'This design uses an HTTP API. Move to a REST API only for API keys, request validation or AWS WAF, which an HTTP API does not have.',
        'https://aws.amazon.com/api-gateway/pricing/'
      ),
      costTrap(
        'DynamoDB on demand',
        'A million writes cost $0.625. It suits traffic that comes and goes, and costs more than provisioned capacity when the traffic is steady.',
        'Once you know the pattern, switch a steady table to provisioned capacity with auto scaling.',
        'https://aws.amazon.com/dynamodb/pricing/'
      ),
      costTrap(
        'Traces of every quiet second',
        'X-Ray costs $5.00 for each million traces, five times as much as the requests. Lambda traces the first request of every second, so an API with few requests has most of them traced.',
        'Turn tracing on for the functions you are looking at, and off for the rest.',
        'https://aws.amazon.com/cloudwatch/pricing/'
      ),
    ],
    interactiveLabId: 'aws-transit-gateway-walkthrough',
    tags: ['Serverless', 'API', 'Cost-Effective'],
  },
  'data-lake': {
    title: 'Data Lake Architecture',
    category: 'Analytics',
    complexity: 'Level 300',
    description:
      'Files in Amazon S3 that analysts query with SQL: AWS Glue cleans them every night, and Lake Formation says who may read what.',
    promise:
      'All your data in one Amazon S3 bucket, cleaned by AWS Glue, and open to SQL in Amazon Athena with no server to run.',
    estimatedCost: 'About $30 a month',
    howItWorks: [
      'Raw events and batch files land in the bronze prefix of an encrypted Amazon S3 data lake bucket.',
      'Every night an AWS Glue crawler records the columns of the new raw files, and an AWS Glue job turns the day before into Parquet tables, with a folder for each day, in the silver and gold prefixes.',
      'The AWS Glue Data Catalog lists the columns and folders of every table, and AWS Lake Formation decides who may read which one.',
      'Analysts run SQL on the curated tables with Amazon Athena. No server is needed, and a query that reads too much is stopped.',
      'A lifecycle rule puts every file of 128 KB or more into S3 Intelligent-Tiering, which makes files cheaper to keep when nobody reads them. Its archive tiers stay off, because Athena can’t read those.',
    ],
    keyServices: [
      service(
        'Amazon S3',
        'storage',
        'Holds the data in three stages: raw, clean, and added up.',
        awsIcon('s3')
      ),
      service(
        'AWS Glue ETL job',
        'filter_alt',
        'Turns one day of raw files into clean Parquet tables every night.',
        awsIcon('glue')
      ),
      service(
        'AWS Glue crawler',
        'travel_explore',
        'Finds out which columns the raw files have.',
        awsIcon('glue-crawler')
      ),
      service(
        'AWS Glue Data Catalog',
        'schema',
        'The list of tables, their columns and their folders.',
        awsIcon('glue-data-catalog')
      ),
      service(
        'AWS Lake Formation',
        'shield_lock',
        'Decides who may read which table.',
        awsIcon('lake-formation')
      ),
      service(
        'Amazon Athena',
        'troubleshoot',
        'Runs SQL on the files, with a limit on what one query may read.',
        awsIcon('athena')
      ),
      service(
        'S3 Intelligent-Tiering',
        'savings',
        'Lowers the price of files that nobody reads.',
        awsIcon('s3-intelligent-tiering')
      ),
    ],
    practices: [
      'Convert raw JSON/CSV data to compressed Parquet or Apache Iceberg and partition by date to minimize Athena scan cost.',
      'Block all public S3 access at the account and bucket levels and enforce KMS encryption.',
      'Set Athena workgroup per-query data scan limits to prevent runaway ad-hoc queries.',
    ],
    outcome: [
      'Analysts ask questions in SQL and see only the tables they were given. Storage and queries grow apart from each other, and neither waits for a server.',
      'One Terraform file that builds all of it, for about $30 a month at list price in US East (N. Virginia) with 1,000 GB stored and 2 TB read. The job in it is a small example with orders, for you to replace.',
    ],
    overview: `
      <h2>Architecture Overview</h2>
      <p>A data lake keeps raw data as it came, next to clean tables made from it. Storage and queries are separate here, so you pay for each on its own.</p>
      <h3>Workflow</h3>
      <ul>
        <li><strong>Collect:</strong> Your systems put files into one <strong>Amazon S3</strong> bucket, in a folder for each day.</li>
        <li><strong>Describe:</strong> An <strong>AWS Glue crawler</strong> finds the columns of the raw files and writes them into the Glue Data Catalog.</li>
        <li><strong>Clean:</strong> An <strong>AWS Glue job</strong> drops duplicates every night and writes the day as Parquet tables.</li>
        <li><strong>Protect:</strong> <strong>AWS Lake Formation</strong> lets analysts read the clean tables and not the raw files.</li>
        <li><strong>Ask:</strong> Analysts use <strong>Amazon Athena</strong> to run SQL on the files in S3.</li>
      </ul>
    `,
    interactiveLabId: 'aws-transit-gateway-walkthrough',
    whenNotToUse: [
      'An application that changes single rows all day. That is a job for a database.',
      'A few GB of data. One PostgreSQL database answers the same questions with less to run.',
    ],
    finopsCostTraps: [
      costTrap(
        'Queries that read everything',
        'Athena costs $5.00 for each TB it reads, and a query on plain CSV reads all of it.',
        'Store the data as compressed Parquet, split it by date, and set a limit for each workgroup.',
        'https://aws.amazon.com/athena/pricing/'
      ),
      costTrap(
        'Millions of small files',
        'S3 bills $0.005 for each 1,000 files written, and small files make every query slower too.',
        'Collect the data into files of 128 MB or more before you store it.',
        'https://aws.amazon.com/s3/pricing/'
      ),
    ],
    tags: ['Big Data', 'Analytics', 'Data Lake'],
  },
  'hybrid-connectivity': {
    title: 'Hybrid Connectivity',
    category: 'Connectivity',
    complexity: 'Level 400',
    description:
      'A data center joined to three AWS networks over two private Direct Connect lines, with a VPN behind them and one hub in the middle.',
    promise:
      'Private lines from your data center to every AWS network through one hub, with an encrypted VPN that takes over when the lines are down.',
    estimatedCost: 'About $4,160 a month',
    howItWorks: [
      'Two dedicated lines run from the on-premises router to two AWS Direct Connect locations. Each one carries a transit virtual interface.',
      'A Direct Connect gateway joins both lines to the AWS Transit Gateway of the region.',
      'The production, non-production and shared services VPCs attach to the transit gateway. Separate route tables keep production and non-production apart.',
      'An AWS Site-to-Site VPN connection over the internet takes over through BGP when Direct Connect is down.',
      'Route 53 VPC Resolver endpoints in the shared services VPC answer names both ways: the data center asks for names in AWS, and the VPCs ask for names in Active Directory.',
    ],
    keyServices: [
      service(
        'AWS Direct Connect',
        'settings_input_component',
        'Two private lines to AWS, in two buildings. You order these.',
        awsIcon('direct-connect')
      ),
      service(
        'AWS Direct Connect gateway',
        'merge_type',
        'Joins both lines to the hub and says which ranges you hear.',
        awsIcon('direct-connect-gateway')
      ),
      service(
        'AWS Transit Gateway',
        'hub',
        'The hub where every network meets, with a route table for each kind.',
        awsIcon('transit-gateway')
      ),
      service(
        'Amazon VPC',
        'lan',
        'Three networks, none with a way to the internet.',
        awsIcon('vpc')
      ),
      service(
        'AWS Site-to-Site VPN',
        'vpn_key',
        'The encrypted backup, up all the time.',
        awsIcon('site-to-site-vpn')
      ),
      service(
        'Amazon Route 53 VPC Resolver',
        'dns',
        'Lets each side find the names of the other.',
        awsIcon('route-53-resolver')
      ),
    ],
    practices: [
      'Terminate Direct Connect circuits in two distinct colocation facilities for physical diversity.',
      'Where the line must be encrypted, use MACsec on the connections that support it (10 Gbps and up), or IPsec on the others.',
      'Segment production and non-production VPC attachments into separate Transit Gateway route tables.',
    ],
    outcome: [
      'Your data center and three AWS networks meet in one hub, and traffic moves to the backup by itself when both lines are down.',
      'One Terraform file that builds the AWS side of it: the hub, the VPCs, the gateway, the VPN and DNS. You order the two lines yourself, because each needs a cable in a building. With them it costs about $4,160 a month at list price in US East (N. Virginia), and $3,285 of that is the two ports.',
    ],
    overview: `
      <h2>Architecture Overview</h2>
      <p>Two private lines with <strong>AWS Direct Connect</strong> join your data center to AWS, and a VPN over the internet stands behind them. Every network meets in one hub.</p>
      <h3>Key Components</h3>
      <ul>
        <li><strong>AWS Direct Connect:</strong> Two dedicated lines from your premises to AWS, in two different buildings.</li>
        <li><strong>AWS Transit Gateway:</strong> The hub that joins the lines, the VPN and three VPCs, with a route table for each kind of traffic.</li>
        <li><strong>AWS Site-to-Site VPN:</strong> The backup, encrypted and always up.</li>
        <li><strong>Route 53 VPC Resolver:</strong> Answers names for both sides.</li>
      </ul>
    `,
    interactiveLabId: 'aws-transit-gateway-walkthrough',
    whenNotToUse: [
      'A small office. A Site-to-Site VPN over the internet is enough, and it is ready in a day.',
      'A company with nothing on-premises. There is nothing to connect.',
    ],
    finopsCostTraps: [
      costTrap(
        'Ports are billed by the hour',
        'A dedicated port costs $0.30 an hour at 1 Gbps and $2.25 at 10 Gbps, used or not. It is billed from the day it is up, or 90 days after AWS issues the letter for the cable, whichever comes first.',
        'Start with a hosted connection from an AWS Direct Connect Partner when you need less than 1 Gbps.',
        'https://aws.amazon.com/directconnect/pricing/'
      ),
      costTrap(
        'Transit Gateway on every path',
        'Each attachment costs $0.05 an hour and each GB $0.02, so many small VPCs add up.',
        'Share a VPC between teams where you can, and peer the two VPCs that talk the most.',
        'https://aws.amazon.com/transit-gateway/pricing/'
      ),
    ],
    tags: ['Networking', 'Hybrid Cloud', 'Enterprise'],
  },
};

export const gcpArchitectures = {
  'global-load-balancing': {
    title: 'Global Load Balancing',
    category: 'Compute & Networking',
    complexity: 'Production',
    description:
      'Global external HTTP(S) load balancing with Cloud Armor, regional failover policies, and CDN edge caching for resilient web workloads.',
    promise:
      'One anycast address, automatic failover between regions, and Cloud Armor at the edge, in front of Cloud Run and Compute Engine.',
    howItWorks: [
      'Visitors reach one anycast IP address, and Google takes the connection at the edge location nearest to them.',
      'Google Cloud Armor checks each request against its rules and rate limits before it reaches a backend.',
      'The load balancer’s URL map picks the backend service for the address that was asked for.',
      'The backend service sends the request to the nearest healthy region, to Compute Engine instance groups or Cloud Run.',
      'Cloud CDN answers for files it has cached, so those requests never reach a region.',
    ],
    topology: {
      caption:
        'Anycast ingress through Google Front End and Cloud Armor to regional backend services',
      surrounding: ['Cloud DNS', 'Cloud Armor', 'Cloud Monitoring', 'VPC Network'],
      stages: [
        stage(
          'users-anycast',
          'Global Clients & Anycast IP',
          'Traffic terminates at the nearest Google edge PoP over single anycast VIP.',
          'Edge PoP',
          'TLS 1.3 + HTTP/2'
        ),
        stage(
          'cloud-armor',
          'Cloud Armor Security Policy',
          'Layer-7 filtering against OWASP Top 10 with adaptive rate limiting.',
          'Edge Defense',
          'WAF Prevention'
        ),
        stage(
          'gfe-url-map',
          'URL Map & SSL Proxy',
          'Content-based routing directing traffic to nearest healthy backend region.',
          'Google Front End',
          'Region Affinity'
        ),
        stage(
          'backend-services',
          'Multi-Region Backend Services',
          'Regional managed instance groups and serverless network endpoint groups.',
          'Region Primary & Secondary',
          'Capacity Health Checks'
        ),
        stage(
          'cloud-cdn',
          'Cloud CDN Cache Fill',
          'Edge caching for static assets with signed URL validation for private media.',
          'Edge Cache',
          'Origin Shield'
        ),
      ],
    },
    hotspots: [
      hotspot(
        'spot-armor',
        [25, 35],
        'Cloud Armor',
        'Edge DDoS & WAF Rules',
        'Filters malicious requests before they reach the backends.'
      ),
      hotspot(
        'spot-urlmap',
        [50, 50],
        'Global Forwarding',
        'Anycast URL Map',
        'Directs clients to lowest-latency regional backends.'
      ),
      hotspot(
        'spot-backends',
        [75, 65],
        'Backend Services',
        'Autoscaling Compute',
        'Regional instance groups scaling dynamically on CPU load.'
      ),
    ],
    services: [
      service(
        'Global External Application Load Balancer',
        'hub',
        'Distributes HTTP(S) traffic across multiple cloud regions using Google global network.'
      ),
      service(
        'Google Cloud Armor',
        'shield',
        'Provides enterprise DDoS protection, IP allowlisting, and OWASP rule inspection.'
      ),
      service(
        'Cloud CDN',
        'cached',
        'Caches static and dynamic content at Google points of presence globally.'
      ),
      service(
        'Compute Engine MIGs',
        'dns',
        'Autoscaling regional managed instance groups running containerized application tiers.'
      ),
    ],
    practices: [
      'Attach a Cloud Armor security policy with a rate limit to every backend service.',
      'Give instance groups a health check with a timeout under 5 seconds. Serverless backends take none.',
      'Enforce modern TLS profile requiring TLS 1.2+ with restricted cipher suites.',
    ],
    outcome: [
      'Moves traffic to a healthy region, typically seconds after health checks fail, with DDoS protection at the edge.',
    ],
    overview: `
      <h2>Architecture Overview</h2>
      <p>This reference architecture leverages Google Cloud Global External Application Load Balancer with Cloud Armor to deliver resilient, high-performance web applications across multiple regions.</p>
      <h3>Core Components</h3>
      <ul>
        <li><strong>Global Forwarding Rule:</strong> Single anycast IP address advertising via BGP worldwide.</li>
        <li><strong>Cloud Armor Policy:</strong> Evaluates incoming requests at the Google edge against OWASP CRS rulesets.</li>
        <li><strong>Regional Backend Services:</strong> Balances requests across independent regional compute pools based on capacity and proximity.</li>
      </ul>
    `,
    terraformCode: `resource "google_compute_global_forwarding_rule" "default" {
  name       = "global-alb-rule"
  target     = google_compute_target_https_proxy.default.id
  port_range = "443"
  ip_address = google_compute_global_address.default.address
}`,
    whenNotToUse: [
      'Services that only other services call, in one region. Use an internal load balancer.',
      'A static website. Cloud Storage with Cloud CDN serves it with no backend to run.',
    ],
    finopsCostTraps: [
      costTrap(
        'Cloud Armor by the request',
        'A policy costs $5 a month and each rule $1, and then every million requests $0.75.',
        'Put many addresses in one rule, and remove rules that never match.',
        'https://cloud.google.com/armor/pricing'
      ),
      costTrap(
        'Requests answered on another continent',
        'Traffic between regions in North America and Europe costs $0.05 for each GiB.',
        'Run backends on each continent where you have many users, so requests stay there.',
        'https://cloud.google.com/vpc/network-pricing'
      ),
    ],
    interactiveLabId: 'gcp-shared-vpc-walkthrough',
    tags: ['Networking', 'Security', 'Global', 'Compute'],
  },
  'bigquery-data-lake': {
    title: 'BigQuery Data Lake',
    category: 'Data & Analytics',
    complexity: 'Production',
    description:
      'Analytics architecture combining BigQuery, Knowledge Catalog, and Cloud Storage lifecycle controls for governed enterprise reporting.',
    promise:
      'Serverless analytics with a data catalog, automatic storage lifecycles, column-level access control and customer-managed keys.',
    howItWorks: [
      'Sources land their files in a Cloud Storage bucket, where lifecycle rules move old files to cheaper storage.',
      'Knowledge Catalog, formerly Dataplex, finds the schemas, profiles the quality of the data and makes it searchable.',
      'The data is loaded and transformed into partitioned BigQuery tables. Policy tags hide sensitive columns, and Cloud KMS holds the keys.',
      'Analysts read authorized views through Looker, and see only the columns they are allowed to.',
    ],
    topology: {
      caption: 'Data lake ingestion, transformation, and governed consumption architecture',
      surrounding: ['Knowledge Catalog', 'Cloud KMS', 'Cloud IAM', 'VPC Service Controls'],
      stages: [
        stage(
          'ingest-gcs',
          'Cloud Storage Raw Lake',
          'Multi-zone raw data buckets with lifecycle transitions to nearline storage.',
          'Landing Zone',
          'Object Versioning'
        ),
        stage(
          'dataplex-discovery',
          'Knowledge Catalog (formerly Dataplex)',
          'Finds schemas and profiles data quality.',
          'Governance Mesh',
          'Policy Tag RBAC'
        ),
        stage(
          'bigquery-warehouse',
          'BigQuery Unified Warehouse',
          'Partitioned and clustered analytical datasets with customer-managed keys.',
          'Analytics Engine',
          'Column-Level Access Control'
        ),
        stage(
          'consumption-bi',
          'Enterprise BI & Looker',
          'Governed semantic layer connecting business analysts to curated views.',
          'Consumption Tier',
          'Authorized Views'
        ),
      ],
    },
    hotspots: [
      hotspot(
        'spot-gcs',
        [20, 40],
        'Raw Storage',
        'Cloud Storage Bucket',
        'Landing bucket with object lifecycle rules and KMS encryption.'
      ),
      hotspot(
        'spot-dataplex',
        [50, 50],
        'Knowledge Catalog',
        'Governance Zone',
        'Discovers schemas and describes the data.'
      ),
      hotspot(
        'spot-bq',
        [80, 60],
        'BigQuery Core',
        'Serverless SQL',
        'Optimized partitioned storage for fast SQL queries.'
      ),
    ],
    services: [
      service(
        'BigQuery',
        'storage',
        'Serverless enterprise data warehouse supporting petabyte-scale SQL queries.'
      ),
      service(
        'Google Cloud Storage',
        'folder',
        'Durable object storage foundation for structured and unstructured data assets.'
      ),
      service(
        'Knowledge Catalog (formerly Dataplex)',
        'analytics',
        'Unified data fabric for centralized data discovery, governance, and quality metrics.'
      ),
      service(
        'Cloud KMS',
        'vpn_key',
        'Provides customer-managed encryption keys for stored data assets.'
      ),
    ],
    practices: [
      'Partition BigQuery tables on ingestion date or timestamp and cluster by high-cardinality query keys.',
      'Protect columns with personal data by BigQuery policy tags.',
      'Apply automated Cloud Storage lifecycle rules transitioning raw data to Coldline after 90 days.',
    ],
    outcome: [
      'Delivers a governed, secure analytics platform with automated data cataloging and fast SQL queries.',
    ],
    overview: `
      <h2>Architecture Overview</h2>
      <p>This reference design establishes a modern enterprise data lakehouse combining Cloud Storage object storage with BigQuery analytics and Knowledge Catalog governance.</p>
    `,
    terraformCode: `resource "google_bigquery_dataset" "analytics" {
  dataset_id    = "enterprise_lake"
  friendly_name = "Governed Data Lake"
  location      = "US"
}`,
    interactiveLabId: 'gcp-shared-vpc-walkthrough',
    whenNotToUse: [
      'An application that reads and writes single rows. Use Cloud SQL or Spanner.',
      'A few GB of data. One database answers the same questions with less to set up.',
    ],
    finopsCostTraps: [
      costTrap(
        'Queries that read everything',
        'BigQuery costs $6.25 for each TiB a query reads, after the first one each month, and SELECT * reads every column.',
        'Split tables by date, require that filter, and set a limit on the bytes a query may bill.',
        'https://cloud.google.com/bigquery/pricing'
      ),
      costTrap(
        'Raw files kept in several regions',
        'Dual-region and multi-region buckets cost more for every GB, and raw files can usually be fetched again.',
        'Keep raw files in one region, and let a lifecycle rule move old ones to Coldline.'
      ),
    ],
    tags: ['Data', 'Analytics', 'Governance', 'BigQuery'],
  },
  'hybrid-interconnect': {
    title: 'Hybrid Interconnect',
    category: 'Networking',
    complexity: 'Mission Critical',
    description:
      'Private connectivity pattern using Dedicated Interconnect, Cloud Router, and HA VPN fallback for critical hybrid systems.',
    promise:
      'Four Dedicated Interconnect connections in two metros, the layout Google’s 99.99% SLA asks for, with HA VPN tunnels behind them.',
    howItWorks: [
      'Two edge routers in your data center announce its routes to Google Cloud over BGP.',
      'Dedicated Interconnect connects them through two metros, with two connections in each, so no single site carries everything.',
      'In each of two regions, a Cloud Router exchanges routes over two VLAN attachments and moves traffic when a path fails.',
      'An HA VPN over the internet waits as an encrypted backup. Interconnect itself is not encrypted by default.',
      'A Shared VPC network carries the connection to the service projects, so each team does not build its own.',
    ],
    topology: {
      caption: 'Hybrid on-premises to Google Cloud routing topology with BGP multi-pathing',
      surrounding: ['Cloud Router', 'Dedicated Interconnect', 'HA Cloud VPN', 'Cloud Monitoring'],
      stages: [
        stage(
          'onprem-dc',
          'Customer Data Center',
          'Redundant edge routers with 10 Gbps connections to two metros.',
          'On-Premises',
          'BGP Active-Active'
        ),
        stage(
          'colocation-meet',
          'Colocation facilities',
          'Two connections in each of two metros, in separate zones.',
          'Partner PoP',
          'Physical Diversity'
        ),
        stage(
          'cloud-router',
          'Cloud Router & VLAN Attachments',
          'Dynamic route exchange with Multi-Exit Discriminator metric controls.',
          'Google Network',
          'BGP Keepalives'
        ),
        stage(
          'ha-vpn-backup',
          'HA Cloud VPN Fallback',
          'Encrypted backup path when the connections are down. Interconnect itself is not encrypted by default.',
          'Internet Transport',
          'IKEv2 Encryption'
        ),
        stage(
          'shared-vpc',
          'Shared VPC Host Network',
          'Central hub network distributing connectivity across spoke projects.',
          'Platform Network',
          'Private Google Access'
        ),
      ],
    },
    hotspots: [
      hotspot(
        'spot-interconnect',
        [25, 40],
        'Dedicated Interconnect',
        '10 Gbps VLAN Attachments',
        'Primary high-bandwidth fiber connection to Google network.'
      ),
      hotspot(
        'spot-router',
        [55, 50],
        'Cloud Router',
        'BGP Peering Engine',
        'Handles dynamic route advertisement and metric failover.'
      ),
      hotspot(
        'spot-vpn',
        [80, 65],
        'HA VPN Standby',
        'Encrypted Fallback',
        'Standby IPsec tunnels ready for seamless failover.'
      ),
    ],
    services: [
      service(
        'Dedicated Interconnect',
        'settings_ethernet',
        'Provides direct physical fiber cross-connects between on-premises and Google networks.'
      ),
      service(
        'Cloud Router',
        'router',
        'Exchanges routes between enterprise on-premises networks and Google VPCs via BGP.'
      ),
      service(
        'HA Cloud VPN',
        'vpn_lock',
        'Delivers 99.99% SLA encrypted backup IPsec tunnels over standard public connectivity.'
      ),
      service(
        'Shared VPC',
        'hub',
        'Centralizes network administration and connects workloads across multiple service projects.'
      ),
    ],
    practices: [
      'For 99.99%, order four connections, two in each of two metros, with four VLAN attachments in two regions, two Cloud Routers and global routing.',
      'Configure Cloud Router BGP keepalive intervals and advertise summary routes only.',
      'Deploy HA Cloud VPN with automated failover testing to maintain 99.99% availability.',
    ],
    outcome: [
      'Keeps the two networks connected when a circuit, a facility or a metro fails, with routes that move by themselves.',
    ],
    overview: `
      <h2>Architecture Overview</h2>
      <p>This mission-critical networking pattern connects corporate data centers to Google Cloud using redundant Dedicated Interconnect circuits backed by high-availability IPsec tunnels.</p>
    `,
    terraformCode: `resource "google_compute_router" "hybrid_router" {
  name    = "cr-hybrid-hub"
  network = "shared-vpc"
  bgp {
    asn = 64514
  }
}`,
    interactiveLabId: 'gcp-shared-vpc-walkthrough',
    whenNotToUse: [
      'Test environments. An HA VPN is far cheaper and enough for them.',
      'A company with nothing on-premises. There is nothing to connect.',
    ],
    finopsCostTraps: [
      costTrap(
        'Four connections, all day',
        'A 10 Gbps connection costs about $1,699 a month, used or not, and this design has four.',
        'When you need less than 10 Gbps, ask a partner for a smaller connection first.',
        'https://cloud.google.com/network-connectivity/interconnect/pricing'
      ),
      costTrap(
        'Traffic that crosses the ocean',
        'Traffic between a region in Europe and one in North America costs $0.05 for each GiB.',
        'Land the connection in the region where the workloads run.',
        'https://cloud.google.com/vpc/network-pricing'
      ),
    ],
    tags: ['Networking', 'Hybrid Cloud', 'Interconnect', 'Enterprise'],
  },
  'vertex-ai-pipeline': {
    title: 'Vertex AI Pipeline',
    category: 'AI/ML',
    complexity: 'Production',
    description:
      'Machine learning from data to an approved model in service, with pipelines, a feature store and a model registry, across development, test and production projects.',
    promise:
      'Reproducible Kubeflow-based machine learning pipelines with unified feature serving and automated CI/CD artifact registration.',
    howItWorks: [
      'Raw data becomes features in the feature store, so training and serving use the same values.',
      'A code change starts the pipeline, which validates the data, trains the model and evaluates it, using images from Artifact Registry.',
      'A model that passes its evaluation goes to the Model Registry with a record of how it was made.',
      'After somebody approves it, an endpoint serves predictions. Monitoring watches for skew and drift, and can start a new training run.',
    ],
    topology: {
      caption: 'Machine learning lifecycle from data to an approved model in service',
      surrounding: ['Model Registry', 'Artifact Registry', 'Cloud Storage', 'Cloud IAM'],
      stages: [
        stage(
          'data-feature',
          'Feature Store & Extraction',
          'Centralized feature registry ensuring training-serving feature consistency.',
          'Feature Store',
          'Point-in-Time Joins'
        ),
        stage(
          'pipeline-orch',
          'Pipelines in Gemini (formerly Vertex AI Pipelines)',
          'Serverless workflow execution running orchestrated data validation and training steps.',
          'Workflow Engine',
          'Artifact Lineage'
        ),
        stage(
          'model-eval',
          'Automated Evaluation & Registry',
          'Performance metric gating and model registration with version lineage.',
          'Model Registry',
          'Approval Gates'
        ),
        stage(
          'endpoint-deploy',
          'Managed Prediction Endpoint',
          'Managed endpoint with autoscaling, and monitoring for feature skew and drift.',
          'Serving Cluster',
          'Model Monitoring'
        ),
      ],
    },
    hotspots: [
      hotspot(
        'spot-pipeline',
        [30, 45],
        'Pipeline Engine',
        'Serverless Workflows',
        'Executes repeatable training steps with complete artifact lineage.'
      ),
      hotspot(
        'spot-registry',
        [60, 55],
        'Model Registry',
        'Governed Models',
        'Tracks model versioning, evaluations, and compliance approvals.'
      ),
      hotspot(
        'spot-serving',
        [85, 65],
        'Prediction Endpoint',
        'Autoscaling Serving',
        'Inference endpoints with drift monitoring.'
      ),
    ],
    services: [
      service(
        'Pipelines in Gemini (formerly Vertex AI Pipelines)',
        'account_tree',
        'Orchestrates machine learning training and evaluation workflows using Kubeflow components.'
      ),
      service(
        'Model Registry',
        'inventory_2',
        'Centralizes model lifecycle management, version tracking, and deployment promotion.'
      ),
      service(
        'Feature Store',
        'dataset',
        'Serves online and offline feature representations with point-in-time correctness.'
      ),
      service(
        'Cloud Artifact Registry',
        'layers',
        'Houses custom container images and execution packages with vulnerability scanning.'
      ),
    ],
    practices: [
      'Log all pipeline runs with execution metadata and dataset snapshots for full auditability.',
      'Enforce continuous model monitoring on production endpoints to detect feature skew and drift.',
      'Run training workloads in isolated VPC networks with private Google access enabled.',
    ],
    outcome: [
      'Accelerates reliable model production releases with end-to-end traceability and automated quality gating.',
    ],
    overview: `
      <h2>Architecture Overview</h2>
      <p>This MLOps blueprint provides a scalable, repeatable foundation for building, evaluating, and deploying machine learning models on Google Cloud.</p>
    `,
    terraformCode: `resource "google_vertex_ai_endpoint" "prod_endpoint" {
  # The name of an endpoint is a number.
  name         = "1234567890"
  display_name = "Production Prediction Endpoint"
  location     = "us-central1"
}`,
    interactiveLabId: 'gcp-shared-vpc-walkthrough',
    whenNotToUse: [
      'A model that is trained once a year. A script and a container do the job.',
      'Early research. A notebook is faster while the question still changes.',
    ],
    finopsCostTraps: [
      costTrap(
        'Endpoints that never stop',
        'An endpoint is billed for every hour its machines run, even with no request, and GPUs make that expensive.',
        'Remove the model from test endpoints when nobody is testing, and use batch prediction where an answer can wait.'
      ),
      costTrap(
        'Feature serving sized for the peak',
        'Online serving is billed for the capacity you set, all day.',
        'Let it scale with the traffic, and serve only the features a live model reads.'
      ),
    ],
    tags: ['AI/ML', 'MLOps', 'Vertex AI', 'Pipelines'],
  },
  'zero-trust-security': {
    title: 'Zero Trust Security',
    category: 'Security',
    complexity: 'Mission Critical',
    description:
      'Identity-Aware Proxy and Chrome Enterprise Premium architecture enforcing context-aware access and workload isolation across environments.',
    promise:
      'Zero-VPN employee and contractor access enforced by context-aware device health signals, IAM conditions, and VPC Service Controls.',
    howItWorks: [
      'The person signs in, and Chrome Enterprise Premium, formerly BeyondCorp Enterprise, reports the health of the device.',
      'Identity-Aware Proxy checks both on every request, and lets it through only when the access level is met.',
      'VPC Service Controls draws a perimeter around the APIs of BigQuery and Cloud Storage, which lowers the risk of data leaving.',
      'Compute Engine and GKE answer without public IP addresses, and Security Command Center collects the findings.',
    ],
    topology: {
      caption: 'Context-aware access to private workloads, without a VPN',
      surrounding: [
        'Chrome Enterprise Premium (formerly BeyondCorp Enterprise)',
        'Cloud Identity',
        'VPC Service Controls',
        'Security Command Center',
      ],
      stages: [
        stage(
          'client-context',
          'Context-Aware Device Ingress',
          'Endpoint health signals, OS patch status, and geographic geolocation checks.',
          'Endpoint Device',
          'Device Certificate'
        ),
        stage(
          'iap-perimeter',
          'Identity-Aware Proxy (IAP)',
          'Central reverse proxy verifying user identity and access levels per request.',
          'Access Gateway',
          'Context-Aware Policy'
        ),
        stage(
          'vpc-controls',
          'VPC Service Controls Perimeter',
          'Perimeter around Google’s APIs that lowers the risk of data leaving BigQuery and Cloud Storage.',
          'Security Perimeter',
          'Exfiltration Prevention'
        ),
        stage(
          'protected-workload',
          'Isolated Enterprise Workloads',
          'Internal compute services operating without public IP addresses or jump boxes.',
          'Private Spoke VPC',
          'Private Service Connect'
        ),
      ],
    },
    hotspots: [
      hotspot(
        'spot-iap',
        [25, 40],
        'Identity Proxy',
        'Identity-Aware Proxy',
        'Authenticates and authorizes requests before reaching backend VPCs.'
      ),
      hotspot(
        'spot-perimeter',
        [55, 55],
        'Service Perimeter',
        'VPC Service Controls',
        'Keeps the APIs of BigQuery and Cloud Storage inside a perimeter.'
      ),
      hotspot(
        'spot-workload',
        [80, 65],
        'Private Services',
        'Internal Workload',
        'Workload isolated in private subnets accessible only via IAP.'
      ),
    ],
    services: [
      service(
        'Identity-Aware Proxy',
        'verified_user',
        'Controls access to web applications and VMs running on Google Cloud without VPNs.'
      ),
      service(
        'VPC Service Controls',
        'security',
        'Establishes service perimeters around Google Cloud APIs to lower the risk of data leaving.'
      ),
      service(
        'Chrome Enterprise Premium (formerly BeyondCorp Enterprise)',
        'lock',
        'Enforces real-time context-aware access policies combining user identity and device posture.'
      ),
      service(
        'Security Command Center',
        'policy',
        'Provides threat detection, vulnerability scanning, and compliance tracking.'
      ),
    ],
    practices: [
      'Require multi-factor authentication and managed device certificates for all internal resources.',
      'Enforce VPC Service Controls perimeters encompassing BigQuery, Cloud Storage, and Compute APIs.',
      'Audit access logs continuously through Security Command Center with automated alert routing.',
    ],
    outcome: [
      'Eliminates legacy corporate VPN overhead while enforcing granular, real-time context-aware security policies.',
    ],
    overview: `
      <h2>Architecture Overview</h2>
      <p>This zero-trust reference architecture, the model Google calls BeyondCorp, enables secure, context-aware access to corporate applications without traditional VPN concentrators or jump hosts.</p>
    `,
    terraformCode: `resource "google_iap_web_type_app_engine_iam_member" "iap_app" {
  app_id = "default"
  role   = "roles/iap.httpsResourceAccessor"
  member = "group:internal-engineers@example.com"
}`,
    interactiveLabId: 'gcp-shared-vpc-walkthrough',
    whenNotToUse: [
      'A public website where customers sign in with their own accounts. This design is for the people who work for you.',
      'A company with no Google Workspace or Cloud Identity, so Google knows nothing about its people or devices.',
    ],
    finopsCostTraps: [
      costTrap(
        'Licenses for everyone',
        'Chrome Enterprise Premium costs $6 for each user every month.',
        'License the people who open protected applications, and review the list every quarter.',
        'https://chromeenterprise.google/products/chrome-enterprise-premium/'
      ),
      costTrap(
        'Dry-run logs left on',
        'Trying a perimeter in dry-run mode logs every request it would have refused, and Cloud Logging bills by volume.',
        'Try one perimeter at a time, and exclude the entries you have already dealt with.'
      ),
    ],
    tags: ['Security', 'Zero Trust', 'BeyondCorp', 'Identity'],
  },
  'cloud-run-microservices': {
    title: 'Cloud Run Microservices',
    category: 'Serverless',
    complexity: 'Production',
    description:
      'Containerized microservices pattern using Cloud Run, Eventarc, and Pub/Sub with autoscaling and per-service least-privilege IAM.',
    promise:
      'Microservices that scale to zero, with minimum instances where a cold start would hurt, and events that keep them apart.',
    howItWorks: [
      'Users call the public Cloud Run service, which scales with the requests, and Cloud Trace follows each one.',
      'The service answers at once and publishes the slow work as a message to Pub/Sub. Messages that keep failing go to a dead-letter topic.',
      'Eventarc turns each message into an event and sends it to the service that handles it.',
      'The internal Cloud Run service does the work. It accepts internal traffic only, and reaches the private database through Direct VPC egress.',
    ],
    topology: {
      caption: 'Event-driven serverless microservices with Pub/Sub message broker and Cloud Run',
      surrounding: ['Eventarc', 'Cloud Pub/Sub', 'Cloud Tasks', 'Cloud Trace'],
      stages: [
        stage(
          'ingress-run',
          'Public Gateway Service',
          'Stateless frontend API container auto-scaling from zero on demand.',
          'API Ingress',
          'mTLS & IAM Tokens'
        ),
        stage(
          'pubsub-broker',
          'Cloud Pub/Sub Messaging',
          'High-throughput asynchronous message broker with dead-letter queueing.',
          'Event Backbone',
          'At-Least-Once Delivery'
        ),
        stage(
          'eventarc-triggers',
          'Eventarc Event Router',
          'Standardized CloudEvents routing triggers dispatching to worker microservices.',
          'Event Routing',
          'CloudEvents v1.0'
        ),
        stage(
          'worker-services',
          'Internal Processing Services',
          'Worker containers with internal ingress only, reaching the VPC through Direct VPC egress.',
          'Internal Microservices',
          'Internal Ingress Only'
        ),
      ],
    },
    hotspots: [
      hotspot(
        'spot-ingress',
        [20, 40],
        'Cloud Run API',
        'Serverless API',
        'Handles HTTP requests, with minimum instances to cut cold starts.'
      ),
      hotspot(
        'spot-pubsub',
        [50, 55],
        'Pub/Sub Broker',
        'Message Queue',
        'Decouples service communication with persistent delivery guarantees.'
      ),
      hotspot(
        'spot-workers',
        [80, 65],
        'Cloud Run Workers',
        'Private Workers',
        'Scales horizontally on backlog queue depth without idle compute cost.'
      ),
    ],
    services: [
      service(
        'Google Cloud Run',
        'cloud',
        'Runs stateless containerized microservices that scale down to zero when idle.'
      ),
      service(
        'Cloud Pub/Sub',
        'send',
        'Decouples microservices through scalable asynchronous event ingestion and delivery.'
      ),
      service(
        'Eventarc',
        'bolt',
        'Routes events from Cloud Storage, BigQuery, and custom apps in standard CloudEvents format.'
      ),
      service(
        'Cloud Monitoring & Trace',
        'insights',
        'Provides distributed request tracing and latency waterfall analysis across services.'
      ),
    ],
    practices: [
      'Configure internal microservices with internal ingress to prevent public internet access.',
      'Attach dead-letter topics and retry policies to every Pub/Sub subscription.',
      'Reach private databases through Direct VPC egress.',
    ],
    outcome: [
      'Provides a highly elastic, cost-efficient microservices architecture with zero idle compute infrastructure.',
    ],
    overview: `
      <h2>Architecture Overview</h2>
      <p>This event-driven microservices pattern couples Google Cloud Run container execution with Cloud Pub/Sub and Eventarc routing for scalable, decoupled services.</p>
    `,
    terraformCode: `resource "google_cloud_run_v2_service" "api_service" {
  name     = "orders-api"
  location = "us-central1"
  template {
    containers {
      image = "us-docker.pkg.dev/project/repo/orders-api:v1.0"
    }
  }
}`,
    interactiveLabId: 'gcp-shared-vpc-walkthrough',
    whenNotToUse: [
      'Work that runs for longer than an hour. Cloud Run services stop a request after 60 minutes.',
      'Software that needs its own disk or changes to the kernel. Use GKE or Compute Engine.',
    ],
    finopsCostTraps: [
      costTrap(
        'CPU that is always on',
        'With instance-based billing, one small instance (1 vCPU, 512 MiB) costs about $50 a month without a single request.',
        'Keep request-based billing for ordinary APIs, and pay for minimum instances only where a cold start hurts.',
        'https://cloud.google.com/run/pricing'
      ),
      costTrap(
        'No limit on instances',
        'A burst of traffic, wanted or not, starts more instances, and each one is billed.',
        'Set a maximum for every service, and put Cloud Armor in front of the public one.'
      ),
    ],
    tags: ['Serverless', 'Containers', 'Microservices', 'Event-Driven'],
  },
};

export const finopsArchitectures = {
  'multi-cloud-cost-optimization': {
    title: 'Multi-Cloud Cost Optimization',
    category: 'Cost Analysis',
    complexity: 'Production',
    description:
      'One cost table for AWS, Azure and Google Cloud, with the same columns and the same four tags, and a weekly list of what is idle or too large.',
    promise:
      'One FOCUS cost table that unites Azure, AWS, and Google Cloud billing exports, and a weekly job that tells the owners what is idle or too large.',
    estimatedCost: 'About $20 a month',
    howItWorks: [
      'AWS Data Exports and Azure Cost Management write a cost file every day, and this design copies the files to Cloud Storage. Cloud Billing writes Google Cloud’s own costs straight to BigQuery.',
      'Once a day, Dataflow converts the three to FOCUS 1.2 and matches the tags, so the same column means the same thing.',
      'BigQuery keeps every charge in one table, and a small one with daily totals for the dashboard.',
      'A weekly job gathers what each cloud says is idle or too large, adds commitments that nobody uses, and sends its advice to the owners of the workloads. They decide what to change.',
    ],
    topology: {
      caption:
        'Three cost exports become one FOCUS table, and the table feeds a report and a weekly list of advice',
      surrounding: [
        'FinOps Open Cost and Usage Specification',
        'BigQuery',
        'Tag dictionary',
        'Weekly advice',
      ],
      stages: [
        stage(
          'cloud-exports',
          'Cloud Billing Exports',
          'Daily cost files from AWS Data Exports, Azure Cost Management, and Google Cloud Billing.',
          'Multi-Cloud Ingestion',
          'No stored keys'
        ),
        stage(
          'normalization-engine',
          'FOCUS normalization',
          'Converts each provider’s export to FOCUS 1.2, and matches the tags.',
          'Data Transformation',
          'Tag dictionary'
        ),
        stage(
          'unified-lake',
          'One cost table',
          'Keeps every charge of the three clouds, with billed and amortized cost.',
          'Cost Repository',
          'Queries must name their days'
        ),
        stage(
          'actionable-recommendations',
          'Weekly rightsizing job',
          'Lists what is idle, too large or paid for and not used.',
          'Advice',
          'Changes nothing by itself'
        ),
      ],
    },
    hotspots: [
      hotspot(
        'spot-exports',
        [25, 40],
        'Provider Exports',
        'Billing Data Ingestion',
        'Collects the cost exports of AWS, Azure and Google Cloud.'
      ),
      hotspot(
        'spot-focus',
        [55, 50],
        'FOCUS Normalizer',
        'Schema Standardizer',
        'Converts billing lines to FOCUS 1.2.'
      ),
      hotspot(
        'spot-recommend',
        [80, 65],
        'Weekly advice',
        'Rightsizing job',
        'Lists resources that are idle or too large, and commitments nobody uses.'
      ),
    ],
    keyServices: [
      service(
        'AWS Data Exports',
        'upload_file',
        'Writes AWS costs and AWS’s own advice to Amazon S3.',
        awsIcon('cost-and-usage-report')
      ),
      service(
        'Azure Cost Management',
        'upload_file',
        'Writes Azure costs to Blob Storage every day.',
        azureIcon('cost-export')
      ),
      service(
        'Cloud Billing export',
        'receipt_long',
        'Writes Google Cloud costs straight to BigQuery.',
        gcpIcon('management-tools')
      ),
      service(
        'Cloud Storage',
        'folder_open',
        'Receives the files, and keeps the tag dictionary.',
        gcpIcon('cloud-storage')
      ),
      service(
        'Dataflow',
        'transform',
        'Converts the three exports to FOCUS 1.2 and matches the tags.',
        gcpIcon('data-analytics')
      ),
      service(
        'BigQuery',
        'database',
        'Keeps every charge of three clouds in one table.',
        gcpIcon('bigquery')
      ),
      service(
        'Data Studio',
        'analytics',
        'Shows spend by team and by cloud, at no charge of its own.',
        gcpIcon('looker')
      ),
      service(
        'Cloud Run',
        'event_repeat',
        'Runs the weekly job that writes the advice.',
        gcpIcon('cloud-run')
      ),
    ],
    practices: [
      'Pick one FOCUS version for the shared table, and convert each provider’s export to it. This design uses 1.2, which all three can fill for the most part.',
      'Agree on four tags in every cloud: cost center, environment, owner and application. A rule in each cloud has to ask for them, because this design only reads them.',
      'Compare one full month with the invoice of each provider before anybody relies on the table.',
      'Let the weekly job advise and the owner decide. Its account can read costs, and cannot touch a workload.',
    ],
    outcome: [
      'One table that answers what a team spends in three clouds, and a list every week of what its owner could make smaller or remove.',
      'One Terraform file that builds the Google Cloud part, for about $20 a month at list price in Iowa with 10 million bill lines a month. You switch on the exports in each cloud’s console, and you write the two programs it runs.',
    ],
    overview: `
      <h2>Architecture Overview</h2>
      <p>Each cloud writes its bill in its own way. The FinOps Open Cost and Usage Specification (FOCUS) gives the bills the same columns, and all three clouds can export it now. They do not follow the same version, and some columns stay empty.</p>
      <p><strong>Dataflow</strong> takes away the last differences and matches the tags. <strong>BigQuery</strong> keeps the result, so a question about cost has one answer for three clouds. <strong>Cloud Run</strong> starts a job each week that tells the owners what they could make smaller or remove.</p>
      <h3>What you write yourself</h3>
      <p>Two programs: the pipeline that converts the files, and the job that writes the advice. A person also switches on the exports in the billing console of each cloud.</p>
    `,
    whenNotToUse: [
      'One cloud. Its own cost tools already show everything in one place.',
      'Resources without tags. The table would be complete, and still nobody could say whose cost it is.',
    ],
    finopsCostTraps: [
      costTrap(
        'Queries over years of bills',
        'BigQuery costs $6.25 for each TiB a query reads, after the first one each month.',
        'This design splits the table by the day of the charge, refuses a query that names no days, and gives the dashboard a small table of its own.',
        'https://cloud.google.com/bigquery/pricing'
      ),
      costTrap(
        'Resizing on the average',
        'A machine that looks idle on average can still need its memory once a day, and an outage costs more than the saving.',
        'Look at 30 days of peaks, memory included, before you make it smaller.'
      ),
    ],
    interactiveLabId: 'landing-zone-builder-output',
    tags: ['FinOps', 'Multi-Cloud', 'Cost Optimization', 'FOCUS'],
  },
  'real-time-cost-dashboard': {
    title: 'Real-time Cost Dashboard',
    category: 'Reporting',
    complexity: 'Production',
    description:
      'A dashboard with an estimate of what each team spends on Google Cloud, less than half an hour old, and the billed cost beside it when that arrives.',
    promise:
      'Near real-time estimated spend, from usage metrics times list price, corrected every day by the billing exports.',
    estimatedCost: 'About $150 a month',
    howItWorks: [
      'Every five minutes a small job reads usage from Cloud Monitoring and puts it on Pub/Sub. The billing export follows hours later, and Google gives no promise of when.',
      'Dataflow multiplies the usage by list price and adds the team that owns the project, which gives an estimate.',
      'BigQuery stores the estimates by the hour. A daily job puts the billed cost beside them, and from then on the billed cost is the one that counts.',
      'The dashboard shows both and says which is which. A sudden jump in the estimate alerts the team on call.',
    ],
    topology: {
      caption: 'A fast path with estimates, and a daily path with billed cost',
      surrounding: ['Pub/Sub', 'Dataflow', 'Data Studio', 'Alert webhook'],
      stages: [
        stage(
          'stream-ingest',
          'Cloud Usage Metric Streaming',
          'Reads usage every five minutes. The billing export follows hours later.',
          'Usage sources',
          'Read access to metrics only'
        ),
        stage(
          'stream-processing',
          'Usage times list price',
          'Prices the usage and adds the team that owns the project.',
          'Stream processor',
          'Windows of five minutes'
        ),
        stage(
          'timeseries-store',
          'Estimate and billed cost',
          'Keeps both by the hour, and marks which one is an estimate.',
          'BigQuery',
          'Corrected every day'
        ),
        stage(
          'executive-dashboard',
          'Dashboard and alert',
          'Estimated spend through the day, a warning when it jumps, and billed cost a day or two later.',
          'Reporting',
          'Estimates are labeled'
        ),
      ],
    },
    hotspots: [
      hotspot(
        'spot-stream',
        [25, 40],
        'Usage stream',
        'Usage numbers',
        'Collects usage from Cloud Monitoring every five minutes.'
      ),
      hotspot(
        'spot-enrich',
        [55, 55],
        'Pricing',
        'Usage times list price',
        'Works out an estimate and adds the team.'
      ),
      hotspot(
        'spot-dash',
        [80, 65],
        'Dashboard',
        'Estimate and billed cost',
        'Shows both numbers for each team.'
      ),
    ],
    keyServices: [
      service(
        'Cloud Monitoring',
        'monitoring',
        'Knows how much of each resource is in use, within minutes.',
        gcpIcon('observability')
      ),
      service(
        'Cloud Billing export',
        'receipt_long',
        'Brings the billed cost hours later, and the price list every day.',
        gcpIcon('management-tools')
      ),
      service(
        'Pub/Sub',
        'send',
        'Holds the usage until Dataflow has read it.',
        gcpIcon('data-analytics')
      ),
      service(
        'Dataflow',
        'water_drop',
        'Multiplies usage by list price and adds the team.',
        gcpIcon('data-analytics')
      ),
      service(
        'BigQuery',
        'database',
        'Keeps the estimate and the billed cost side by side.',
        gcpIcon('bigquery')
      ),
      service(
        'Cloud Run',
        'event_repeat',
        'Collects the usage, and brings in the billed cost every day.',
        gcpIcon('cloud-run')
      ),
      service(
        'Alert webhook',
        'notifications_active',
        'Tells the team on call when the estimate jumps.',
        gcpIcon('integration-services')
      ),
      service(
        'Data Studio',
        'dashboard',
        'Shows both numbers, and says which one is an estimate.',
        gcpIcon('looker')
      ),
    ],
    practices: [
      'Write “estimate” next to every number that is one. It is the list price, without free tiers, credits or commitments.',
      'Look at two windows, one hour and 24 hours, so you catch both a sudden jump and one that builds up over a day.',
      'Give each team a view of its own spend and budget, and send a jump to the team on call.',
    ],
    outcome: [
      'Teams see an estimate of today’s spend today, and the team on call hears about a jump within about an hour. The billed cost corrects the estimate a day or two later.',
      'One Terraform file that builds the Google Cloud part, for about $150 a month at list price in Iowa with 1,000 metrics watched. Most of that is the pipeline that never stops. You switch on the billing exports, and you write the programs it runs.',
    ],
    overview: `
      <h2>Architecture Overview</h2>
      <p>A bill is exact and late. Usage is there within minutes, and has no price on it. This design puts the two together for Google Cloud: usage times list price gives an <strong>estimate</strong> today, and the billing export corrects it later.</p>
      <h3>How late is the bill</h3>
      <p>Google gives no promise about when billing data reaches BigQuery. AWS refreshes its exports at least once a day, and Azure says 8 to 24 hours for most business accounts. So the daily job waits 24 hours and then goes over the last five days again.</p>
      <h3>What the estimate leaves out</h3>
      <p>It covers only the metrics that you gave a price. It knows nothing about free tiers, credits, commitments or tax. Use it to notice a jump, and never to charge a team.</p>
    `,
    interactiveLabId: 'landing-zone-builder-output',
    whenNotToUse: [
      'A small bill. The provider’s own daily view, with a budget alert, is enough.',
      'Workloads whose cost nobody would change during the day. Then tomorrow’s bill is soon enough.',
    ],
    finopsCostTraps: [
      costTrap(
        'A pipeline that never sleeps',
        'One streaming worker with 4 vCPUs and 15 GB costs about $240 a month in Dataflow, before its data.',
        'This design starts with half of that, 2 vCPUs and 8 GB. Run it once an hour as a batch when an hour of delay is fine.',
        'https://cloud.google.com/dataflow/pricing'
      ),
      costTrap(
        'Writing every event',
        'The old streaming inserts, which Google now also calls the Storage Write API (REST), cost $0.01 for each 200 MiB. The gRPC version costs $0.025 for each GiB, with 2 TiB free each month.',
        'Use the gRPC Storage Write API, and add up the events by the minute first.',
        'https://cloud.google.com/bigquery/pricing'
      ),
    ],
    tags: ['FinOps', 'Dashboards', 'Streaming', 'Analytics'],
  },
  'chargeback-allocation': {
    title: 'Chargeback & Allocation',
    category: 'Billing',
    complexity: 'Standard',
    description:
      'Allocation framework for unit-economics reporting with cost ownership, shared resource split rules, and monthly chargeback automation.',
    promise:
      'Full allocation of shared costs to business units, with split rules for idle capacity, overhead and network.',
    howItWorks: [
      'The bills for shared things, such as clusters, the network hub and logging, are collected in one place.',
      'Each one is split by measured use, or by a fixed share where nothing can be measured, such as idle capacity and support.',
      'The split costs are joined with business numbers, which gives a figure such as the cost of one order.',
      'The finance ledger gets the entries each month, and every team gets a report with the rules that made it.',
    ],
    topology: {
      caption: 'Shared cost pool decomposition and automated chargeback allocation pipeline',
      surrounding: [
        'ERP Integration',
        'Cluster Telemetry',
        'Shared Network Hub',
        'Billing Reports',
      ],
      stages: [
        stage(
          'shared-pools',
          'Shared Infrastructure Pools',
          'Aggregates shared costs: Kubernetes clusters, transit gateways, support tiers, and logging.',
          'Shared Cost Pool',
          'Audit Logging'
        ),
        stage(
          'split-rules',
          'Allocation Engine & Split Rules',
          'Applies proportional consumption algorithms based on CPU, memory, and network bytes.',
          'Allocation Logic',
          'Mathematical Reconciliation'
        ),
        stage(
          'unit-economics',
          'Unit Economics Calculation',
          'Correlates allocated cloud spend with business KPIs such as transactions or active users.',
          'Business Intelligence',
          'Historical Baseline'
        ),
        stage(
          'ledger-export',
          'Financial Ledger & Chargeback',
          'Exports clean journal entries to corporate ERP systems for monthly internal billing.',
          'Finance Gateway',
          'Reconciled journal entries'
        ),
      ],
    },
    hotspots: [
      hotspot(
        'spot-pool',
        [25, 40],
        'Shared Pool',
        'Unallocated Resources',
        'Centralizes shared network, Kubernetes, and support expenditures.'
      ),
      hotspot(
        'spot-rules',
        [55, 55],
        'Split Rules',
        'Proportional Algorithms',
        'Distributes shared costs based on actual container resource usage.'
      ),
      hotspot(
        'spot-ledger',
        [80, 65],
        'Finance Ledger',
        'ERP Journal Export',
        'Generates automated chargeback reports for finance.'
      ),
    ],
    services: [
      service(
        'Cloud Billing Allocation Engine',
        'calculate',
        'Splits shared costs by the rules you set.'
      ),
      service(
        'Container Cost Telemetry',
        'view_in_ar',
        'Extracts pod-level CPU and memory consumption to calculate cluster chargeback.'
      ),
      service(
        'BigQuery Financial Models',
        'table_chart',
        'Runs reconciliation queries balancing allocated costs to invoice totals.'
      ),
      service(
        'Cloud Workflow Scheduler',
        'schedule',
        'Triggers monthly chargeback report generation and journal distribution.'
      ),
    ],
    practices: [
      'Reconcile allocated totals with raw provider invoices to ensure zero untracked unallocated cost.',
      'Combine static tag allocations with dynamic metric allocations for container workloads.',
      'Publish transparent allocation formulas to all engineering product owners.',
    ],
    outcome: [
      'Establishes clear financial accountability by giving every shared cost an owner, by a rule each team can read.',
    ],
    overview: `
      <h2>Architecture Overview</h2>
      <p>This architecture automates the decomposition and chargeback of shared cloud resources, ensuring every dollar spent on shared clusters, networks, and licenses is assigned to a responsible cost center.</p>
    `,
    terraformCode: `resource "google_bigquery_routine" "chargeback_split" {
  dataset_id   = "finops_allocation"
  routine_id   = "calculate_kubernetes_chargeback"
  routine_type = "PROCEDURE"
  language     = "SQL"
  # A placeholder. Your split rules go here.
  definition_body = "SELECT 1;"
}`,
    interactiveLabId: 'landing-zone-builder-output',
    whenNotToUse: [
      'A company with one product and one budget. Splitting the bill changes no decision.',
      'Resources without tags. Start with the tags, or most of the cost lands in the shared pool.',
    ],
    finopsCostTraps: [
      costTrap(
        'Counting everything again',
        'A job that reads every past bill each night costs more every month.',
        'Split the tables by the day of the charge, and recalculate only the month that is still open.'
      ),
      costTrap(
        'Measuring that costs more than it finds',
        'Collectors on every Kubernetes node use CPU and memory that the clusters then pay for.',
        'Measure once a minute, not every few seconds, and keep only the numbers the split needs.'
      ),
    ],
    tags: ['FinOps', 'Chargeback', 'Allocation', 'Unit Economics'],
  },
  'ri-savings-plan-automation': {
    title: 'RI & Savings Plan Automation',
    category: 'Automation',
    complexity: 'Production',
    description:
      'Automation workflow for committed-use planning, purchase simulation, and policy-based guardrails to reduce avoidable spend.',
    promise:
      'Continuous coverage targeting with risk-managed break-even simulation, minimizing unblended on-demand compute overages.',
    howItWorks: [
      'BigQuery holds 30, 60 and 90 days of use from AWS, Azure and Google Cloud, and shows how much of it is steady.',
      'A simulation job compares one-year and three-year terms and finds when each would pay for itself.',
      'Finance and platform receive the proposal and approve or decline it. A person makes the purchase.',
      'A daily check flags every term 60 days before it ends, and that starts a new simulation.',
    ],
    topology: {
      caption: 'Commitment discount evaluation, purchase simulation, and coverage guardrails',
      surrounding: [
        'Commitment API',
        'Risk Modeling Engine',
        'Approval Gateway',
        'Expiration Monitor',
      ],
      stages: [
        stage(
          'baseline-analysis',
          'Historical Baseline Analyzer',
          'Evaluates rolling 30/60/90-day stable compute, memory, and database usage footprints.',
          'Usage Profiler',
          'Seasonality Smoothing'
        ),
        stage(
          'break-even-sim',
          'Commitment Simulation Engine',
          'Simulates 1-year and 3-year commitment discount curves to identify break-even horizons.',
          'Risk Calculator',
          'Utilization Floor'
        ),
        stage(
          'approval-dispatch',
          'Approval & Notification Gate',
          'Dispatches purchase recommendation packets to finance and platform stakeholders.',
          'Governance Gate',
          'Dual Sign-Off'
        ),
        stage(
          'portfolio-monitor',
          'Commitment Lifecycle Monitor',
          'Continuously monitors portfolio expiration dates and flags expiring terms 60 days ahead.',
          'Portfolio Tracker',
          'Expiration Alerts'
        ),
      ],
    },
    hotspots: [
      hotspot(
        'spot-baseline',
        [25, 40],
        'Usage Baseline',
        'Historical Compute',
        'Identifies stable continuous compute floor across regions.'
      ),
      hotspot(
        'spot-sim',
        [55, 50],
        'Discount Simulator',
        'Break-Even Model',
        'Models savings vs commitment risk across contract tiers.'
      ),
      hotspot(
        'spot-alerts',
        [80, 65],
        'Expiration Tracker',
        'Lifecycle Warnings',
        'Alerts finance before commitment windows lapse.'
      ),
    ],
    services: [
      service(
        'Cloud Commitment Recommendations API',
        'savings',
        'Surfaces native provider reserved instance and committed use discount recommendations.'
      ),
      service(
        'Commitment Modeling Engine',
        'tune',
        'Simulates blended compute and flexible savings plan trade-offs.'
      ),
      service(
        'Automation Worker',
        'bolt',
        'Executes automated recommendation digestion and notification dispatch.'
      ),
      service(
        'Cloud Monitoring Alerts',
        'notifications_active',
        'Sends 60-day, 30-day, and 15-day commitment expiry notifications.'
      ),
    ],
    practices: [
      'Maintain a target commitment coverage between 70% and 85% of baseline capacity to prevent over-commitment.',
      'Prioritize flexible compute commitment tiers over rigid single-zone instance reservations.',
      'Conduct quarterly reviews of expiring commitments to stagger expiration waves.',
    ],
    outcome: [
      'Lowers compute cost through higher commitment coverage, with a person approving every purchase.',
    ],
    overview: `
      <h2>Architecture Overview</h2>
      <p>This automation blueprint optimizes cloud commitment purchases by analyzing baseline compute demand, modeling break-even timelines, and providing structured workflows for reserved capacity management.</p>
    `,
    terraformCode: `# No metric tells you that a commitment is about to end, so a job looks every day.
resource "google_cloud_scheduler_job" "commitment_expiration" {
  name      = "commitment-expiration-check"
  schedule  = "0 7 * * *"
  time_zone = "Etc/UTC"

  http_target {
    http_method = "POST"
    uri         = google_cloud_run_v2_service.commitments.uri
    oidc_token {
      service_account_email = google_service_account.commitments.email
    }
  }
}`,
    interactiveLabId: 'terraform-validate-walkthrough',
    whenNotToUse: [
      'A company about to change its platform. A commitment for machines you will switch off is money lost.',
      'Use that goes up and down with the season. Commit only to the part that is always there.',
    ],
    finopsCostTraps: [
      costTrap(
        'Three years on one kind of machine',
        'The longest and most specific terms give the biggest discount, and they keep you on hardware that ages.',
        'Prefer one-year and flexible terms, and leave part of the use without a commitment.'
      ),
      costTrap(
        'Commitments nobody uses',
        'A commitment is billed even when the machines it was bought for are gone.',
        'Check the use of each one every day, and alert when it drops.'
      ),
    ],
    tags: ['FinOps', 'Automation', 'Savings Plans', 'Reserved Instances'],
  },
  'budget-policy-framework': {
    title: 'Budget & Policy Framework',
    category: 'Governance',
    complexity: 'Mission Critical',
    description:
      'Governance architecture tying budget thresholds to policy enforcement, alert routing, and escalation workflows by cost center.',
    promise:
      'Budgets that warn people everywhere and stop machines only in sandboxes, because a budget alone never caps spend.',
    howItWorks: [
      'Budgets are set on the billing account, on folders or cost centers, and on single projects.',
      'Alerts at 50%, 80%, 100% and 120% go to Pub/Sub. A function reads the rules and tells the owner and finance.',
      'In sandbox and lab projects, the function sets an Organization Policy that blocks expensive machine types.',
      'At the limit it also stops the machines there. Billing data arrives late, so some overspend is still possible.',
    ],
    topology: {
      caption:
        'Hierarchical budget allocation, multi-tier threshold alerting, and policy enforcement',
      surrounding: [
        'Budget API',
        'Cloud Organization Policies',
        'Notification Routing',
        'Automated Guardrails',
      ],
      stages: [
        stage(
          'hierarchical-budgets',
          'Hierarchical Budget Allocations',
          'Granular budget scopes tied to billing accounts, projects, folders, and cost centers.',
          'Budget Registry',
          'Budgets do not cap spend'
        ),
        stage(
          'multi-threshold-alerts',
          'Graduated Alert Triggers',
          'Configured triggers at 50%, 80%, 100%, and 120% of forecast monthly run rates.',
          'Notification Bus',
          'Tiered Escalation'
        ),
        stage(
          'policy-guardrail',
          'Automated Guardrail Enforcement',
          'Organization Policies restricting expensive VM creation when budgets breach.',
          'Policy Controller',
          'Policy Constraints'
        ),
        stage(
          'sandbox-management',
          'Sandbox Auto-Containment',
          'Stops sandbox machines when a budget is passed. Billing data arrives late, so some overspend is still possible.',
          'Remediation Worker',
          'Automated Shutdown'
        ),
      ],
    },
    hotspots: [
      hotspot(
        'spot-budgets',
        [25, 40],
        'Org Budgets',
        'Hierarchical Quotas',
        'Enforces budget limits aligned with department cost centers.'
      ),
      hotspot(
        'spot-thresholds',
        [55, 55],
        'Alert Tiers',
        'Forecast Triggers',
        'Notifies cost owners when projected burn exceeds targets.'
      ),
      hotspot(
        'spot-containment',
        [80, 65],
        'Auto-Containment',
        'Policy Guardrail',
        'Disables expensive provisioning in sandbox environments on breach.'
      ),
    ],
    services: [
      service(
        'Cloud Billing Budget API',
        'account_balance_wallet',
        'Defines programmatic budget scopes, forecast thresholds, and alert channels.'
      ),
      service(
        'Cloud Organization Policies',
        'policy',
        'Enforces resource creation constraints based on project tags and compliance status.'
      ),
      service(
        'Auto-Remediation Worker',
        'build',
        'Executes automated containment actions for sandbox environments exceeding budgets.'
      ),
      service(
        'Notification Channels',
        'mail',
        'Routes actionable notifications to Slack, PagerDuty, and email distribution groups.'
      ),
    ],
    practices: [
      'Configure budget thresholds on both actual spend and projected monthly forecast.',
      'Let automatic limits act in sandbox and lab projects only.',
      'Require explicit business justification before raising project budget caps.',
    ],
    outcome: [
      'Catches runaway spend early and limits it in sandboxes, though some overspend is still possible.',
    ],
    overview: `
      <h2>Architecture Overview</h2>
      <p>This governance blueprint establishes a comprehensive budget and policy framework that couples automated alerting with policy enforcement to limit runaway infrastructure costs.</p>
    `,
    terraformCode: `resource "google_billing_budget" "budget" {
  billing_account = "012345-567890-ABCDEF"
  display_name    = "Production Department Budget"
  amount {
    specified_amount {
      currency_code = "USD"
      units         = "10000"
    }
  }

  threshold_rules {
    threshold_percent = 0.8
  }

  threshold_rules {
    threshold_percent = 1.0
    spend_basis       = "FORECASTED_SPEND"
  }
}`,
    interactiveLabId: 'terraform-validate-walkthrough',
    whenNotToUse: [
      'Production. This design never stops anything there. It only tells people.',
      'A company where no one answers the alerts. A budget with no owner changes nothing.',
    ],
    finopsCostTraps: [
      costTrap(
        'Work lost in a shutdown',
        'Deleting a sandbox to save money can delete somebody’s work.',
        'Stop the machines first, take a snapshot, and delete only after the owner agrees.'
      ),
      costTrap(
        'Alerts that everyone ignores',
        'A mail to a large list at 50% teaches people to skip the one at 100%.',
        'Send each alert to the owner of that budget, and tell more people only as it gets worse.'
      ),
    ],
    tags: ['FinOps', 'Governance', 'Budgets', 'Policy'],
  },
  'waste-identification-alerts': {
    title: 'Waste Identification & Alerts',
    category: 'Optimization',
    complexity: 'Production',
    description:
      'Continuous anomaly and idle-resource detection pipeline with actionable alerts for compute, storage, and network waste classes.',
    promise:
      'Automatic scanning for unattached disks, orphaned load balancers and idle machines, with an owner’s look and a snapshot before anything goes.',
    howItWorks: [
      'Every day, a read-only job lists the resources in all AWS accounts, Azure subscriptions and Google Cloud projects.',
      'A classifier compares them with their use and marks unattached disks, idle addresses and quiet machines.',
      'Each owner gets a weekly digest of what was found and says what may go.',
      'After that approval, a clean-up job takes a snapshot first and then deletes.',
    ],
    topology: {
      caption:
        'Continuous waste scanning, classification, and automated cleanup recommendation pipeline',
      surrounding: [
        'Resource Graph API',
        'Recommender Service',
        'Notification Integration',
        'Cleanup Automation',
      ],
      stages: [
        stage(
          'resource-inventory',
          'Full Asset Inventory Scan',
          'Daily crawl across all subscriptions and projects inventorying live cloud assets.',
          'Crawler Agent',
          'Read-Only Scanner'
        ),
        stage(
          'waste-classifier',
          'Heuristic Waste Classifier',
          'Evaluates utilization metrics to flag unattached disks, idle IPs, and dormant VMs.',
          'Classification Engine',
          'False Positive Filter'
        ),
        stage(
          'digest-generation',
          'Actionable Digest Routing',
          'Sends each owner a weekly list of what was found, to approve or keep.',
          'Digest Publisher',
          'Owner Attribution'
        ),
        stage(
          'automated-cleanup',
          'Policy-Based Cleanup Engine',
          'After the owner’s approval, takes a snapshot and then deletes.',
          'Execution Worker',
          'Snapshot Backup First'
        ),
      ],
    },
    hotspots: [
      hotspot(
        'spot-scan',
        [25, 40],
        'Asset Scan',
        'Inventory Crawler',
        'Crawls all active resources to detect unattached or unused assets.'
      ),
      hotspot(
        'spot-classify',
        [55, 55],
        'Waste Classifier',
        'Heuristic Rules',
        'Flags unattached storage, idle load balancers, and dormant compute.'
      ),
      hotspot(
        'spot-cleanup',
        [80, 65],
        'Cleanup Worker',
        'Remediation Action',
        'Executes automated pruning with pre-deletion snapshot backups.'
      ),
    ],
    services: [
      service(
        'Cloud Asset Inventory',
        'inventory',
        'Provides real-time metadata scanning across organizational project hierarchies.'
      ),
      service(
        'Cloud Recommender',
        'auto_fix_high',
        'Detects idle machines, unattached disks and oversized databases. Load balancers and old snapshots need a check of your own.'
      ),
      service(
        'Eventarc Automation Trigger',
        'sync',
        'Dispatches cleanup candidate notifications to team webhooks and review queues.'
      ),
      service(
        'Cloud Snapshot Archive',
        'camera_alt',
        'Preserves pre-deletion recovery snapshots before unattached disks are recycled.'
      ),
    ],
    practices: [
      'Enforce mandatory pre-deletion snapshots before any automated disk or volume cleanup.',
      'Run idle resource scans daily, publishing findings to workload owners for verification.',
      'Treat unattached static IP addresses and empty load balancers as immediate cleanup priorities.',
    ],
    outcome: ['Recovers spend from idle and orphaned resources.'],
    overview: `
      <h2>Architecture Overview</h2>
      <p>This automated waste identification blueprint scans cloud environments continuously for unattached storage volumes, dormant virtual machines, idle load balancers, and orphaned IP allocations.</p>
    `,
    terraformCode: `resource "google_cloud_scheduler_job" "waste_audit" {
  name             = "weekly-waste-audit"
  description      = "Triggers weekly idle resource scan"
  schedule         = "0 2 * * 1"
  time_zone        = "Etc/UTC"
  attempt_deadline = "320s"

  http_target {
    http_method = "POST"
    uri         = google_cloud_run_v2_service.waste_scan.uri
    oidc_token {
      service_account_email = google_service_account.waste_scan.email
    }
  }
}`,
    interactiveLabId: 'landing-zone-builder-output',
    whenNotToUse: [
      'Build machines that live for minutes. They look idle to a scan and are gone before anyone reads it.',
      'Resources with no owner. There would be nobody to ask, so start with ownership tags.',
    ],
    finopsCostTraps: [
      costTrap(
        'Deleting the backup you needed',
        'A disk that is attached to nothing may be the only copy of something.',
        'Wait 30 days, respect a keep tag, take a snapshot, and then delete.'
      ),
      costTrap(
        'Snapshots that pile up',
        'The snapshot taken before each deletion is billed too, for as long as it is kept.',
        'Give every one an end date when you take it.'
      ),
    ],
    tags: ['FinOps', 'Optimization', 'Waste Reduction', 'Automation'],
  },
};

export const architecturesByProvider = {
  aws: awsArchitectures,
  azure: azureArchitectures,
  gcp: gcpArchitectures,
  finops: finopsArchitectures,
};
