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
      'Global external Application Load Balancer with Cloud Armor, a cache close to the users, and failover between two regions.',
    promise:
      'One anycast address, automatic failover between regions, and Cloud Armor at the edge, in front of Cloud Run and Compute Engine.',
    estimatedCost: 'About $240 a month',
    howItWorks: [
      'Visitors reach one anycast IP address, and Google takes the connection at the edge location nearest to them.',
      'Google Cloud Armor checks each request against its rules and rate limit before it reaches a backend.',
      'The load balancer’s URL map picks the backend service by the path: /api goes to Cloud Run, everything else to the website on Compute Engine.',
      'The backend service sends the request to the nearest healthy region. When that region fails, the next requests go to the other one.',
      'Cloud CDN answers for files it has cached. Those requests never reach a region, and the Cloud Armor rules do not see them.',
    ],
    keyServices: [
      service(
        'Global external Application Load Balancer',
        'hub',
        'One address for the whole world. Ends TLS close to the user.',
        gcpIcon('networking')
      ),
      service(
        'URL map and backend services',
        'alt_route',
        'Pick the website or the API by the path, and the nearest healthy region.',
        gcpIcon('networking')
      ),
      service(
        'Google Cloud Armor',
        'shield',
        'Blocks known attacks, and addresses that ask too often.',
        gcpIcon('networking')
      ),
      service(
        'Cloud CDN',
        'cached',
        'Keeps copies of the website’s static files close to the users.',
        gcpIcon('networking')
      ),
      service(
        'Compute Engine',
        'dns',
        'Runs the website on two to six servers in each region, and replaces the ones that stop answering.',
        gcpIcon('compute-engine')
      ),
      service(
        'Cloud Run',
        'cloud',
        'Runs the API in both regions, and tells the load balancer when one is unhealthy.',
        gcpIcon('cloud-run')
      ),
    ],
    practices: [
      'Attach a Cloud Armor security policy with a rate limit to every backend service, and put the rules against attacks before the limit.',
      'Give instance groups a health check with a timeout under 5 seconds. Cloud Run takes none: give it a readiness probe and one waiting instance in each region.',
      'Refuse everything older than TLS 1.2 with an SSL policy.',
      'Leave each region enough quota to carry all users until the other one is back.',
    ],
    outcome: [
      'Requests leave a failed region by themselves. A web server that stops answering gets no new requests after about ten seconds. Measure the failover with your own application.',
      'One Terraform file that builds all of it. It costs about $240 a month at list price for a small example in Iowa and Belgium.',
    ],
    overview: `
      <h2>Architecture Overview</h2>
      <p>Two Google Cloud regions run the same website and the same API, and both serve users all the time. A <strong>global external Application Load Balancer</strong> gives them one address and sends each request to the nearest healthy region.</p>
      <h3>When something fails</h3>
      <ul>
        <li><strong>A server:</strong> the load balancer stops using it, and the instance group replaces it.</li>
        <li><strong>A zone:</strong> the servers in the other zones carry on, and so does Cloud Run.</li>
        <li><strong>A region:</strong> requests go to the other one, which adds servers and instances when it gets busy.</li>
      </ul>
      <p>The website and the API fail over on their own. One can move to the other region while the other stays.</p>
    `,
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
      'Raw files in Cloud Storage become clean tables in BigQuery every night. Knowledge Catalog describes and checks them, and analysts see only what they may.',
    promise:
      'Analytics with no server to run: a data catalog, cheaper storage for old files, access rules for single columns, and an encryption key of your own.',
    estimatedCost: 'About $40 a month',
    howItWorks: [
      'Sources land their files in a Cloud Storage bucket, where a lifecycle rule moves files older than 90 days to cheaper storage.',
      'Knowledge Catalog, formerly Dataplex, finds the columns of the files, checks the quality of the data every morning and makes it searchable.',
      'Every night the new files are loaded and cleaned into a BigQuery table with a partition for each day. Policy tags hide the columns with personal data from everybody who was not named, and Cloud KMS holds the key.',
      'Analysts read authorized views through Looker. Each query runs as the person who asks, so they see only the columns they are allowed to.',
    ],
    keyServices: [
      service(
        'Cloud Storage',
        'folder',
        'Keeps the raw files, and moves old ones to cheaper storage.',
        gcpIcon('cloud-storage')
      ),
      service(
        'Knowledge Catalog (formerly Dataplex)',
        'analytics',
        'Lists what is in the lake, and checks the new data every morning.',
        gcpIcon('data-analytics')
      ),
      service(
        'BigQuery',
        'storage',
        'Holds the clean table and runs the SQL, billed by what a query reads.',
        gcpIcon('bigquery')
      ),
      service(
        'Policy tags',
        'label',
        'Close a column with personal data to everybody who was not named.',
        gcpIcon('security-identity')
      ),
      service(
        'Cloud KMS',
        'vpn_key',
        'Holds the key that encrypts the files and the tables.',
        gcpIcon('security-identity')
      ),
      service(
        'Looker',
        'bar_chart',
        'Shows reports from the views. You buy it from Google and connect it.',
        gcpIcon('looker')
      ),
    ],
    practices: [
      'Partition tables by day, sort them by the columns that people filter on, and refuse a query that names no days.',
      'Put a policy tag on every column with personal data, and name the few people who may read it.',
      'Let people read views and not the tables, and let Looker ask as the person and not with one shared account.',
      'Move raw files to Coldline after 90 days. They are kept for the day you have to load them again.',
    ],
    outcome: [
      'Analysts ask questions in SQL or in Looker, and never see a column that was closed to them. An email tells you in the morning when the new data is missing or wrong.',
      'One Terraform file that builds all of it but Looker, for about $40 a month at list price in Iowa (us-central1) with 1,000 GiB stored and 3 TiB read. Looker comes on top, and Google gives its price on request. The table in the file is a small example with orders, for you to replace.',
    ],
    overview: `
      <h2>Architecture Overview</h2>
      <p>A data lake keeps raw data as it came, next to clean tables made from it. Storage and queries are separate here, so you pay for each on its own.</p>
      <h3>Workflow</h3>
      <ul>
        <li><strong>Collect:</strong> Your systems put files into one <strong>Cloud Storage</strong> bucket, in a folder for each day.</li>
        <li><strong>Clean:</strong> Every night the day before is loaded into <strong>BigQuery</strong>, and one SQL query drops duplicates and adds it to the table.</li>
        <li><strong>Check:</strong> <strong>Knowledge Catalog</strong> describes the new rows and tests them. You get an email when a test fails.</li>
        <li><strong>Protect:</strong> <strong>Policy tags</strong> close the columns with personal data, and <strong>Cloud KMS</strong> holds the key for everything.</li>
        <li><strong>Ask:</strong> Analysts read views, in <strong>Looker</strong> or with SQL.</li>
      </ul>
    `,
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
        'Keep raw files in one region, and let a lifecycle rule move old ones to Coldline.',
        'https://cloud.google.com/storage/pricing'
      ),
      costTrap(
        'Looker is not in the total',
        'Google sells Looker with a yearly contract and does not publish the price. It is likely to be more than all the rest here.',
        'Ask for a quote before you plan with it. Until then, analysts can query the same views in the BigQuery console.'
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
    estimatedCost: 'About $7,250 a month',
    howItWorks: [
      'Two edge routers in your data center announce its address ranges to Google Cloud over BGP.',
      'Dedicated Interconnect connects them through two metros, with two connections in each, so no single site carries everything.',
      'In each of two regions, a Cloud Router exchanges routes over two VLAN attachments and moves traffic when a path fails.',
      'An HA VPN over the internet waits as an encrypted backup. Interconnect itself is not encrypted by default.',
      'A Shared VPC network carries the connection to the service projects, so each team does not build its own.',
    ],
    keyServices: [
      service(
        'Dedicated Interconnect',
        'settings_ethernet',
        'Four private lines to Google, in two metros. You order these.',
        gcpIcon('networking')
      ),
      service(
        'Cloud Router',
        'router',
        'Exchanges routes with your routers, so traffic moves by itself.',
        gcpIcon('networking')
      ),
      service(
        'HA VPN',
        'vpn_lock',
        'The encrypted backup, up all the time.',
        gcpIcon('networking')
      ),
      service(
        'Shared VPC',
        'hub',
        'One network that the projects of all teams use.',
        gcpIcon('networking')
      ),
      service(
        'Compute Engine',
        'memory',
        'Servers of one team, in a shared subnet.',
        gcpIcon('compute-engine')
      ),
      service(
        'Google Kubernetes Engine (GKE)',
        'deployed_code',
        'A cluster of another team, in a shared subnet.',
        gcpIcon('gke')
      ),
    ],
    practices: [
      'For 99.99%, order four connections, two in each of two metros, with four VLAN attachments in two regions, two Cloud Routers and global routing.',
      'Give the lines a BGP priority of 200 or less and the VPN 10200 or more, in both directions, so the VPN is used only when no line is left.',
      'Turn on BFD, which notices a dead line in about five seconds, and take each path down once a year to see that the next one works.',
    ],
    outcome: [
      'Keeps the two networks connected when a line, a building or a metro fails, with routes that move by themselves.',
      'One Terraform file that builds the Google Cloud side of it: the shared network, the routers, the VLAN attachments and the VPN. You order the four lines yourself, because each needs a cable in a building. With them it costs about $7,250 a month at list price, and $6,798 of that is the four lines.',
    ],
    overview: `
      <h2>Architecture Overview</h2>
      <p>Four private lines with <strong>Dedicated Interconnect</strong> join your data center to Google Cloud in two metros, and a VPN over the internet stands behind them. One shared network brings them to every team.</p>
      <h3>Key Components</h3>
      <ul>
        <li><strong>Dedicated Interconnect:</strong> Four lines from your routers to Google, two in each metro.</li>
        <li><strong>Cloud Router:</strong> One in each of two regions. It exchanges routes and picks the path.</li>
        <li><strong>HA VPN:</strong> The backup, encrypted and always up.</li>
        <li><strong>Shared VPC:</strong> One network in a host project, used by the projects of the teams.</li>
      </ul>
    `,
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
      'Machine learning from data to an approved model in service, with a pipeline, a feature store, a model registry and an endpoint that is watched.',
    promise:
      'A pipeline that trains and tests a model the same way every time, features that are the same in training and in use, and a person who approves before a model goes live.',
    estimatedCost: 'About $820 a month',
    howItWorks: [
      'Raw data becomes features in the feature store, so training and serving use the same values.',
      'A code change starts the pipeline, which validates the data, trains the model and evaluates it, using images from Artifact Registry.',
      'A model that passes its evaluation goes to the Model Registry with a record of how it was made.',
      'After somebody approves it, an endpoint serves predictions. Monitoring watches the live inputs for skew and drift, and emails you when it is time to train again.',
    ],
    keyServices: [
      service(
        'Cloud Storage',
        'folder',
        'Keeps the raw data, and what each run leaves behind.',
        gcpIcon('cloud-storage')
      ),
      service(
        'BigQuery',
        'storage',
        'Holds the features with their history, for training.',
        gcpIcon('bigquery')
      ),
      service(
        'Feature store',
        'dataset',
        'Gives an application the newest features of one customer.',
        gcpIcon('vertex-ai')
      ),
      service(
        'Pipelines in Gemini (formerly Vertex AI Pipelines)',
        'account_tree',
        'Runs the steps: check the data, train, evaluate, register.',
        gcpIcon('vertex-ai')
      ),
      service(
        'Artifact Registry',
        'layers',
        'Keeps and scans the images of the steps, and the compiled pipelines.',
        gcpIcon('devops')
      ),
      service(
        'Model registry',
        'inventory_2',
        'Lists the versions of a model, and which one is approved.',
        gcpIcon('vertex-ai')
      ),
      service(
        'Online inference',
        'bolt',
        'Answers the applications, with more servers when there is more to do.',
        gcpIcon('vertex-ai')
      ),
      service(
        'Model monitoring',
        'monitoring',
        'Emails you when live inputs move away from the training data.',
        gcpIcon('vertex-ai')
      ),
    ],
    practices: [
      'Record for every run which code, which data and which images went into it, so a result can be repeated and explained.',
      'Run the pipeline as a service account of its own. Without one, Google uses the default account of Compute Engine.',
      'Keep two model servers on the endpoint of production, and watch its inputs for skew and drift.',
      'Let a person approve a model before it is deployed. The role of a pipeline can deploy too, so keep that step out of its code.',
    ],
    outcome: [
      'You can follow a model back to the run, the code and the data that made it. A model goes live after its tests pass and a person agrees.',
      'One Terraform file that builds the place where the pipeline runs, for about $820 a month at list price in Iowa (us-central1) with a small model that is trained once a week. The online feature store is about $690 of that, and you can leave it out. The steps of the pipeline, the schedule, the model on the endpoint and its monitoring are made by your code and your people.',
    ],
    overview: `
      <h2>Architecture Overview</h2>
      <p>A model is only as good as the way it was made. This design makes it the same way every time, writes down how, and lets a person decide when it goes live. Google calls the platform the Gemini platform now. It was called Vertex AI before.</p>
      <h3>One file, two projects</h3>
      <p>Apply the Terraform file once in a project for tests and once in a project for production. A change goes through the first one before it reaches the second. The diagram shows the production project.</p>
    `,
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
        'An online feature store that nobody asks',
        'One node of the online store costs $0.94 an hour, or about $690 a month, even with no request.',
        'Build it only for a live model whose application can’t send the features itself. One store can serve several models.',
        'https://cloud.google.com/products/gemini-enterprise-agent-platform/pricing'
      ),
    ],
    tags: ['AI/ML', 'MLOps', 'Vertex AI', 'Pipelines'],
  },
  'zero-trust-security': {
    title: 'Zero Trust Security',
    category: 'Security',
    complexity: 'Mission Critical',
    description:
      'Private applications behind Identity-Aware Proxy, which checks the person and the device on every request, with a perimeter around the data.',
    promise:
      'Employees and contractors reach internal applications without a VPN. The health of the device, an IAM condition and VPC Service Controls decide what opens.',
    estimatedCost: 'About $590 a month',
    howItWorks: [
      'The person signs in, and Chrome Enterprise Premium, formerly BeyondCorp Enterprise, reports the health of the device.',
      'Identity-Aware Proxy, in the load balancer, checks both on every request, and lets it through only when the access level is met.',
      'VPC Service Controls draws a perimeter around the APIs of BigQuery and Cloud Storage, which lowers the risk of data leaving.',
      'Compute Engine and GKE answer without public IP addresses, and Security Command Center collects the findings.',
    ],
    keyServices: [
      service(
        'Cloud Identity',
        'badge',
        'Knows who your people are, with 2-Step Verification.',
        gcpIcon('security-identity')
      ),
      service(
        'Chrome Enterprise Premium',
        'lock',
        'Reports the state of the laptop. Licensed for each person.',
        gcpIcon('security-identity')
      ),
      service(
        'Identity-Aware Proxy',
        'verified_user',
        'The only door. Checks person and device on every request.',
        gcpIcon('security-identity')
      ),
      service(
        'Compute Engine',
        'memory',
        'Runs the internal application, with no public address.',
        gcpIcon('compute-engine')
      ),
      service(
        'Google Kubernetes Engine (GKE)',
        'deployed_code',
        'Runs the internal services, on private nodes.',
        gcpIcon('gke')
      ),
      service(
        'VPC Service Controls',
        'security',
        'A perimeter around the APIs that hold the data.',
        gcpIcon('security-identity')
      ),
      service('BigQuery', 'database', 'The tables, inside the perimeter.', gcpIcon('bigquery')),
      service(
        'Cloud Storage',
        'folder',
        'The files, inside the perimeter.',
        gcpIcon('cloud-storage')
      ),
      service(
        'Security Command Center',
        'policy',
        'Looks for threats, and emails the people on call.',
        gcpIcon('security-command-center')
      ),
    ],
    practices: [
      'Require 2-Step Verification for every person, and an encrypted, approved laptop for every request.',
      'Start the VPC Service Controls perimeter in dry-run mode, fix what its log shows, and enforce it only then.',
      'Turn on the audit logs of Identity-Aware Proxy, and have each application check the header it signs.',
    ],
    outcome: [
      'People reach the internal applications from anywhere without a VPN, and only from a laptop that meets your rules.',
      'One Terraform file that builds what is inside the project: the proxy, both places to run an application, the data, the perimeter and the alert. The accounts, the licenses and Security Command Center are set up by a person. For 50 people it costs about $590 a month at list price in Iowa, and $300 of that is the licenses.',
    ],
    overview: `
      <h2>Architecture Overview</h2>
      <p>Being on the right network opens nothing here. <strong>Identity-Aware Proxy</strong> checks who is asking and from which laptop, on every request. Google calls this model BeyondCorp.</p>
      <h3>Key Components</h3>
      <ul>
        <li><strong>Cloud Identity and Chrome Enterprise Premium:</strong> Say who the person is and in what state the laptop is.</li>
        <li><strong>Identity-Aware Proxy:</strong> The only door to the applications.</li>
        <li><strong>Compute Engine and GKE:</strong> Run the applications, with no public addresses.</li>
        <li><strong>VPC Service Controls:</strong> Keeps BigQuery and Cloud Storage from being read from outside.</li>
        <li><strong>Security Command Center:</strong> Finds threats and tells the people on call.</li>
      </ul>
    `,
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
      'Two containers on Cloud Run that meet only through a message: Pub/Sub and Eventarc between them, and a service account with few rights for each.',
    promise:
      'Microservices that scale to zero, with minimum instances where a cold start would hurt, and events that keep them apart.',
    estimatedCost: 'About $30 a month',
    howItWorks: [
      'Users call the public Cloud Run service, which scales with the requests. Cloud Trace keeps a sample of them, to show how long they took.',
      'The service answers at once and publishes the slow work as a message to Pub/Sub. Messages that keep failing go to a dead-letter topic.',
      'Eventarc turns each message into an event and sends it to the service that handles it, signed with a service account of its own.',
      'The internal Cloud Run service does the work. It accepts internal traffic only, and reaches the private database through Direct VPC egress.',
    ],
    keyServices: [
      service(
        'Public Cloud Run service',
        'cloud',
        'Answers the users at once, and hands on what takes longer.',
        gcpIcon('cloud-run')
      ),
      service(
        'Pub/Sub',
        'send',
        'Holds the messages between the services, and keeps the ones that fail for a second look.',
        gcpIcon('data-analytics')
      ),
      service(
        'Eventarc',
        'bolt',
        'Turns each message into a signed call to the internal service.',
        gcpIcon('integration-services')
      ),
      service(
        'Internal Cloud Run service',
        'settings',
        'Does the slow work. Nobody can call it from outside.',
        gcpIcon('cloud-run')
      ),
      service(
        'VPC network with Direct VPC egress',
        'lan',
        'The way from the internal service to the database, with no connector to pay for.',
        gcpIcon('networking')
      ),
      service(
        'Database on Compute Engine',
        'storage',
        'PostgreSQL on one small server with a private address and a snapshot every night.',
        gcpIcon('compute-engine')
      ),
      service(
        'Cloud Trace',
        'insights',
        'Shows how long a sample of the requests took.',
        gcpIcon('observability')
      ),
    ],
    practices: [
      'Let internal services accept internal traffic only, and only signed calls.',
      'Give every subscription a dead-letter topic, and that topic a subscription, or the failed messages are lost.',
      'Write the internal service so that the same message can arrive twice without harm.',
      'Give each service an account of its own, with only the rights it needs.',
      'Reach private databases through Direct VPC egress.',
    ],
    outcome: [
      'Users never wait for the slow work, and it is not lost when the service behind it is down. The services cost nothing while nobody calls them. The database server runs all the time.',
      'One Terraform file that builds all of it, and two commands to run after it. It costs about $30 a month at list price for a small example in Iowa.',
    ],
    overview: `
      <h2>Architecture Overview</h2>
      <p>Two services on <strong>Cloud Run</strong> share the work. The public one answers the user at once. The internal one does what takes longer, and hears about it through <strong>Pub/Sub</strong> and <strong>Eventarc</strong>.</p>
      <h3>When something fails</h3>
      <ul>
        <li><strong>The internal service:</strong> users notice nothing. The messages wait and are tried again.</li>
        <li><strong>One bad message:</strong> after about ten tries it goes to the dead-letter topic, and an email tells you.</li>
        <li><strong>The database:</strong> the work waits. There is one server, so somebody has to repair it or restore a snapshot.</li>
      </ul>
    `,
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
      'Splits the cost of shared clusters, networks and logs between teams, by rules everybody can read, and turns each closed month into entries for finance.',
    promise:
      'Every shared cost on the Google Cloud bill gets an owner: by measured use where there is a measure, and by a fixed share for idle capacity and support.',
    estimatedCost: 'About $10 a month',
    howItWorks: [
      'The detailed Google Cloud bill arrives in BigQuery. It has the costs of shared things in it, such as clusters, the network hub and logging.',
      'Each one is split by measured use, or by a fixed share where nothing can be measured, such as idle capacity and support.',
      'The split costs are joined with business numbers that you load, which gives a figure such as the cost of one order.',
      'From day 11, the finance ledger can read the entries of the month before. Every team sees its share in a report, with the rules that made it.',
    ],
    keyServices: [
      service(
        'Google Kubernetes Engine',
        'view_in_ar',
        'Runs the shared clusters, with a namespace for each team.',
        gcpIcon('gke')
      ),
      service(
        'Network hub',
        'hub',
        'The shared network, whose cost is split by the bytes each team sends.',
        gcpIcon('networking')
      ),
      service(
        'Cloud Logging',
        'receipt_long',
        'The logs of the clusters, whose cost is split by volume.',
        gcpIcon('observability')
      ),
      service(
        'Cloud Billing export to BigQuery',
        'request_quote',
        'Brings the detailed bill into one table.',
        gcpIcon('bigquery')
      ),
      service(
        'Cloud Monitoring',
        'monitoring',
        'Knows how much CPU, memory and network each team used.',
        gcpIcon('observability')
      ),
      service(
        'Split rules job on Cloud Run',
        'calculate',
        'Splits every shared cost, and refuses a split that does not add up.',
        gcpIcon('cloudrun')
      ),
      service(
        'Unit cost tables in BigQuery',
        'table_chart',
        'Hold the cost of each team, and of one order or one active user.',
        gcpIcon('bigquery')
      ),
      service(
        'Data Studio',
        'bar_chart',
        'Shows each team its share and the rules behind it.',
        gcpIcon('looker')
      ),
      service(
        'Cloud Scheduler',
        'schedule',
        'Starts the job once a day.',
        gcpIcon('developer-tools')
      ),
    ],
    topology: {
      caption: 'Shared costs, the rules that split them, and the results for teams and finance',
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
          'The detailed bill, with the cost of clusters, the network hub, logging and support.',
          'Shared Cost Pool',
          'Read by one job only'
        ),
        stage(
          'split-rules',
          'Allocation Engine & Split Rules',
          'Splits each pool by CPU, memory, bytes sent and log volume, and the rest by fixed shares.',
          'Allocation Logic',
          'The split has to add up to the bill'
        ),
        stage(
          'unit-economics',
          'Unit Economics Calculation',
          'Divides the cost of a team by its orders or active users.',
          'Business Intelligence',
          'One row for each month'
        ),
        stage(
          'ledger-export',
          'Financial Ledger & Chargeback',
          'Shows the entries of each closed month to the finance system, which reads them.',
          'Finance Gateway',
          'Closed after day 10'
        ),
      ],
    },
    hotspots: [
      hotspot(
        'spot-pool',
        [25, 40],
        'Shared Pool',
        'Unallocated Resources',
        'The costs of the network, the clusters, the logs and support.'
      ),
      hotspot(
        'spot-rules',
        [55, 55],
        'Split Rules',
        'Proportional Algorithms',
        'Splits shared costs by what each team’s containers used.'
      ),
      hotspot(
        'spot-ledger',
        [80, 65],
        'Finance Ledger',
        'Journal entries',
        'Holds the entries of each closed month for finance to read.'
      ),
    ],
    practices: [
      'Compare the total of each month with the invoice before finance books it. The job only checks that the split adds up to the bill it was given.',
      'Put a team label on every project that has one owner, and split by use only what teams really share.',
      'Show the rules next to the numbers, so a team can work out its own share.',
    ],
    outcome: [
      'Every shared cost has an owner, by a rule each team can read, and a cost without a team label shows up as unassigned.',
      'One Terraform file that builds the FinOps project, for about $10 a month at list price in Iowa (us-central1), with 13 months of a bill that grows by 30 GiB a month. You switch on the billing export and build the report yourself.',
    ],
    overview: `
      <h2>Architecture Overview</h2>
      <p>Some costs belong to one team, and a label on the project says which. Others are shared: clusters, the network hub, logs and support. This design gives each of those a rule, and gives every team its part of the bill.</p>
      <h3>By use or by a fixed share</h3>
      <p><strong>Cloud Monitoring</strong> says how much CPU, memory and network each team used, and how many logs it wrote. What nobody used, such as idle capacity, and what nobody can measure, such as support, goes by fixed shares that the teams agree on.</p>
      <h3>When a month is closed</h3>
      <p>Google has the invoice ready by the fifth business day of the next month. The job keeps working on the month before until day 10, and the finance system can read the entries from day 11. A cost that is reported even later is on the next invoice.</p>
    `,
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
        'Extra collectors on every Kubernetes node use CPU and memory that the clusters then pay for.',
        'This design adds none. It reads the numbers that GKE already sends once a minute, and keeps one row a day for each team.'
      ),
    ],
    tags: ['FinOps', 'Chargeback', 'Allocation', 'Unit Economics'],
  },
  'ri-savings-plan-automation': {
    title: 'RI & Savings Plan Automation',
    category: 'Automation',
    complexity: 'Production',
    description:
      'Works out which commitments fit your steady use on AWS, Azure and Google Cloud, and warns before one ends. It only proposes: a person approves and buys.',
    promise:
      'Proposals for one-year and three-year commitments, each with the month it breaks even, and a reminder 60 days before a term ends. Nothing in it can buy: a person approves and makes every purchase.',
    howItWorks: [
      'You load the hourly use of AWS, Azure and Google Cloud into BigQuery. The last 30, 60 and 90 days show how much of it is steady.',
      'A simulation job compares the one-year and three-year terms you can get, and finds the month in which each breaks even.',
      'Finance and platform receive the proposal by email and approve or decline it. A person makes the purchase in the console of that cloud.',
      'A daily check flags every term 60 days before it ends, and that starts a new simulation.',
    ],
    keyServices: [
      service(
        'AWS Savings Plans',
        'savings',
        'Compute on AWS at a lower price, for a promise of one or three years.',
        awsIcon('savings-plans')
      ),
      service(
        'Azure Reservations',
        'event_repeat',
        'The same on Azure. Switch off its automatic renewal.',
        azureIcon('reservations')
      ),
      service(
        'Google Cloud committed use discounts',
        'memory',
        'The same on Google Cloud, by spend or by machine.',
        gcpIcon('computeengine')
      ),
      service(
        'BigQuery',
        'table_chart',
        'Holds the use, the terms on offer, the commitments and the decisions.',
        gcpIcon('bigquery')
      ),
      service(
        'Simulation job on Cloud Run',
        'tune',
        'Works out what to commit to. It proposes and cannot buy.',
        gcpIcon('cloudrun')
      ),
      service(
        'Proposal email from Cloud Monitoring',
        'mail',
        'Asks finance and the platform team for a decision. A person buys.',
        gcpIcon('integrationservices')
      ),
      service(
        'Cloud Scheduler',
        'schedule',
        'Starts the expiry monitor every day.',
        gcpIcon('developer-tools')
      ),
      service(
        'Expiry monitor on Cloud Run',
        'notifications_active',
        'Warns 60 days before a term ends. It cannot renew one.',
        gcpIcon('cloudrun')
      ),
    ],
    topology: {
      caption: 'Steady use, a proposal, a decision by people, and a daily check of end dates',
      surrounding: [
        'Hourly use of three clouds',
        'Simulation job',
        'Finance and platform',
        'Expiry monitor',
      ],
      stages: [
        stage(
          'baseline-analysis',
          'Historical Baseline Analyzer',
          'Finds the use that is there in 95 of 100 hours, over 30, 60 and 90 days.',
          'Usage Profiler',
          'Takes the lowest of the three'
        ),
        stage(
          'break-even-sim',
          'Commitment Simulation Engine',
          'Works out the cost and the break-even month of each one-year and three-year term.',
          'Risk Calculator',
          'Covers 70% to 85% of steady use'
        ),
        stage(
          'approval-dispatch',
          'Approval & Notification Gate',
          'Emails the proposal to finance and the platform team. A person decides, and a person buys.',
          'Governance Gate',
          'No account here can buy'
        ),
        stage(
          'portfolio-monitor',
          'Commitment Lifecycle Monitor',
          'Checks the end dates every day and flags a term 60 days before it ends.',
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
        'Finds the part of your use that is always there.'
      ),
      hotspot(
        'spot-sim',
        [55, 50],
        'Discount Simulator',
        'Break-Even Model',
        'Works out when each term breaks even.'
      ),
      hotspot(
        'spot-alerts',
        [80, 65],
        'Expiration Tracker',
        'Lifecycle Warnings',
        'Tells finance 60 days before a term ends.'
      ),
    ],
    practices: [
      'Aim to cover 70% to 85% of your steady use, and leave the rest on demand.',
      'Prefer commitments on spend, which fit many kinds of machine, over a reservation for one machine in one place.',
      'Buy in small parts through the year, so the terms do not all end on the same day.',
    ],
    outcome: [
      'Commitments that follow the use you always have, and no term that ends without a warning. A person approves and makes every purchase.',
      'One Terraform file that builds the FinOps project and has nothing in it that can buy. It runs for less than one dollar a month at list price in Iowa (us-central1). Loading the use of each cloud is up to you.',
    ],
    overview: `
      <h2>Architecture Overview</h2>
      <p>A commitment lowers the price of cloud use, and you pay for it to the end of the term, used or not. This design does the math and the reminders for that decision, for three clouds at once.</p>
      <h3>What it does not do</h3>
      <p>It does not buy. It holds no key for AWS or Azure, and none of its accounts has a role that may buy a commitment. Finance and the platform team approve or decline a proposal, and a person makes the purchase in the console of that cloud.</p>
      <h3>Break-even</h3>
      <p>The break-even month is when on demand would have cost as much as the whole term. If the use ends before that month, the commitment was the more expensive choice.</p>
    `,
    interactiveLabId: 'terraform-validate-walkthrough',
    whenNotToUse: [
      'A company about to change its platform. A commitment for machines you will switch off is money lost.',
      'Use that goes up and down with the season. Commit only to the part that is always there.',
    ],
    finopsCostTraps: [
      costTrap(
        'Three years on one kind of machine',
        'A long term for one kind of machine keeps you on hardware that ages.',
        'Prefer one-year and flexible terms, and leave part of the use without a commitment.'
      ),
      costTrap(
        'Commitments nobody uses',
        'A commitment is billed even when the machines it was bought for are gone.',
        'Check the use of each one every day, and alert when it drops, as the expiry monitor does here.'
      ),
    ],
    tags: ['FinOps', 'Automation', 'Savings Plans', 'Reserved Instances'],
  },
  'budget-policy-framework': {
    title: 'Budget & Policy Framework',
    category: 'Governance',
    complexity: 'Mission Critical',
    description:
      'Budgets for the billing account, folders, cost centers and projects, with alerts for each owner and automatic limits in sandboxes only.',
    promise:
      'Budgets that warn people everywhere and stop machines only in sandboxes, because a budget alert by itself stops nothing.',
    howItWorks: [
      'Budgets are set on the billing account, on folders or cost centers, and on single projects. Each one has an owner.',
      'Cloud Billing reports to Pub/Sub several times a day. A function reads the rules and tells the owner at 50%, 80%, 100% and 120%, and finance from 100%.',
      'In sandbox and lab projects, the function puts a tag on the project at 80%. The tag switches on an Organization Policy that refuses new machines of large types.',
      'At 100% it also stops the machines that run there, and deletes nothing. Billing data arrives late, so some overspend is still possible.',
    ],
    topology: {
      caption: 'Budgets on every level, alerts at four thresholds, and limits in sandboxes only',
      surrounding: [
        'Cloud Billing budgets',
        'Organization Policy',
        'Cloud Monitoring alerts',
        'Compute Engine',
      ],
      stages: [
        stage(
          'hierarchical-budgets',
          'Budgets on Every Level',
          'One for the billing account, and one for each folder, cost center or project that has an owner.',
          'Cloud Billing',
          'Budgets do not cap spend'
        ),
        stage(
          'multi-threshold-alerts',
          'Alerts at Four Thresholds',
          'At 50%, 80%, 100% and 120% of what was spent, and at 100% of the forecast.',
          'Pub/Sub and a function',
          'Each owner hears first'
        ),
        stage(
          'policy-guardrail',
          'Small Machines Only',
          'At 80%, an Organization Policy refuses new machines of large types in that sandbox.',
          'Sandbox folder',
          'New machines only'
        ),
        stage(
          'sandbox-management',
          'Machines Stopped',
          'At 100%, the machines of that sandbox are stopped. Billing data arrives late, so some overspend is still possible.',
          'Sandbox folder',
          'Stops, never deletes'
        ),
      ],
    },
    hotspots: [
      hotspot(
        'spot-budgets',
        [25, 40],
        'Budgets',
        'An amount and an owner',
        'Compares the spend of each scope with an amount you chose.'
      ),
      hotspot(
        'spot-thresholds',
        [55, 55],
        'Alerts',
        'Four thresholds',
        'Tells the owner when a threshold is passed, and when the month is heading over the budget.'
      ),
      hotspot(
        'spot-containment',
        [80, 65],
        'Sandbox limits',
        'Automatic, in one folder',
        'Refuses new large machines at 80%, and stops running ones at 100%.'
      ),
    ],
    keyServices: [
      service(
        'Cloud Billing budgets',
        'account_balance_wallet',
        'Compare the spend and the forecast of each scope with an amount you chose.',
        gcpIcon('managementtools')
      ),
      service(
        'Pub/Sub',
        'dynamic_feed',
        'Carries the report of every budget to the function.',
        gcpIcon('dataanalytics')
      ),
      service(
        'Cloud Run functions',
        'build',
        'Reads the rules, writes the alert, and limits sandboxes.',
        gcpIcon('cloudrun')
      ),
      service(
        'Cloud Monitoring alerts',
        'mail',
        'Email the owner at every threshold, and finance from 100%.',
        gcpIcon('observability')
      ),
      service(
        'Organization Policy',
        'policy',
        'Refuses new machines of large types in a sandbox at 80%.',
        gcpIcon('securityidentity')
      ),
      service(
        'Compute Engine',
        'dns',
        'Its machines in a sandbox are stopped at 100%, and not deleted.',
        gcpIcon('computeengine')
      ),
    ],
    practices: [
      'Set thresholds on what was spent and on the forecast of the month.',
      'Let automatic limits act in sandbox and lab projects only. Give the function rights in that folder and nowhere else.',
      'Write down why a budget was raised, and who agreed to it.',
    ],
    outcome: [
      'Each owner hears early that spend is running away, and a sandbox is limited by itself. Some overspend is still possible.',
      'One Terraform file that builds the budgets, the alerts, the function with its code, and the two limits for the sandbox folder.',
    ],
    overview: `
      <h2>Architecture Overview</h2>
      <p><strong>Cloud Billing budgets</strong> say how much of an amount is spent. A <strong>function</strong> turns that into a message for the right person. In sandbox projects, and only there, it also acts: at 80% of the budget it refuses new large machines, and at 100% it stops the ones that run.</p>
      <h3>What a stop can break</h3>
      <p>A stopped machine loses what was in its memory, and the work it was doing. Its disks stay, and so does their cost. Nothing is deleted. Everybody who has a sandbox should know this before their project is added.</p>
      <h3>The other kind of budget</h3>
      <p>Google also has spend cap budgets, which pause a service when the amount is reached. One covers a single service in a single project: Cloud Run, Cloud Run functions, the Gemini API or the Gemini Enterprise Agent Platform. Use one for those. For virtual machines there is none, and that is what this design is for.</p>
    `,
    interactiveLabId: 'terraform-validate-walkthrough',
    whenNotToUse: [
      'Production. This design never stops anything there. It only tells people.',
      'A company where no one answers the alerts. A budget with no owner changes nothing.',
      'A sandbox that is mostly databases or storage. This design stops virtual machines, and the rest goes on costing money.',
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
      'A daily look for disks, addresses and machines that nobody uses in AWS, Azure and Google Cloud, with a weekly question to each owner.',
    promise:
      'Automatic scanning for unattached disks, idle addresses and quiet machines, with an owner’s yes and a snapshot before a disk is deleted.',
    estimatedCost: 'About $30 a month',
    howItWorks: [
      'Every day, a read-only job lists the disks, addresses and machines in all AWS accounts, Azure subscriptions and Google Cloud projects.',
      'A classifier compares them with 30 days of use and marks unattached disks, idle addresses and quiet machines.',
      'Each owner gets a weekly digest with a link to what was found, and says on that page what may go.',
      'After that approval, a clean-up job takes a snapshot of the disk first and then deletes it, or stops the machine. It works in the Google Cloud folders you name. Elsewhere, and for addresses, the owner does the last step.',
    ],
    topology: {
      caption:
        'A daily scan, a classifier, a weekly question to each owner, and a clean-up after a yes',
      surrounding: [
        'Cloud Asset Inventory',
        'Recommender',
        'Identity-Aware Proxy',
        'Archive snapshots',
      ],
      stages: [
        stage(
          'resource-inventory',
          'Daily Inventory Scan',
          'Lists disks, addresses and machines in every account, subscription and project.',
          'Scan job',
          'Read-only'
        ),
        stage(
          'waste-classifier',
          'Waste Classifier',
          'Looks at 30 days of use to mark unattached disks, idle addresses and quiet machines.',
          'Classifier job',
          'Respects the keep label'
        ),
        stage(
          'digest-generation',
          'Weekly Digest',
          'Sends each owner a weekly list of what was found, to approve or keep.',
          'Digest job and page',
          'No answer, no action'
        ),
        stage(
          'automated-cleanup',
          'Clean-up After a Yes',
          'After the owner’s approval, takes a snapshot of a disk and then deletes it, or stops a machine.',
          'Clean-up job',
          'Snapshot first'
        ),
      ],
    },
    hotspots: [
      hotspot(
        'spot-scan',
        [25, 40],
        'Inventory scan',
        'Every night, read-only',
        'Lists disks, addresses and machines in three clouds.'
      ),
      hotspot(
        'spot-classify',
        [55, 55],
        'Waste classifier',
        '30 days of use',
        'Marks unattached disks, idle addresses and quiet machines.'
      ),
      hotspot(
        'spot-cleanup',
        [80, 65],
        'Clean-up job',
        'After a person’s yes',
        'Takes a snapshot of a disk and then deletes it, or stops a machine.'
      ),
    ],
    keyServices: [
      service(
        'Cloud Scheduler',
        'schedule',
        'Starts the scan and the classifier every night, and the digest every Monday.',
        gcpIcon('developer-tools')
      ),
      service(
        'Inventory scan (Cloud Run job)',
        'travel_explore',
        'Lists disks, addresses and machines in three clouds, and can change none of them.',
        gcpIcon('cloudrun')
      ),
      service(
        'Cloud Asset Inventory and Recommender',
        'inventory',
        'Google’s own list of resources, and its advice on idle disks, addresses and machines.',
        gcpIcon('managementtools')
      ),
      service(
        'AWS IAM role',
        'verified_user',
        'Lets the scan look at AWS accounts without a stored key.',
        awsIcon('iam-role')
      ),
      service(
        'Microsoft Entra app registration',
        'badge',
        'Lets the scan look at Azure subscriptions without a stored secret.',
        azureIcon('app-registrations')
      ),
      service(
        'BigQuery',
        'database',
        'Keeps 30 days of use, the findings, and every answer.',
        gcpIcon('bigquery')
      ),
      service(
        'Waste classifier (Cloud Run job)',
        'filter_alt',
        'Marks what nobody used for 30 days, and says why.',
        gcpIcon('cloudrun')
      ),
      service(
        'Weekly digest and answer page',
        'mail',
        'Asks each owner once a week: keep it, or let it go.',
        gcpIcon('integrationservices')
      ),
      service(
        'Clean-up job (Cloud Run job)',
        'camera_alt',
        'After a yes, takes a snapshot of a disk and then deletes it, or stops a machine.',
        gcpIcon('cloudrun')
      ),
    ],
    practices: [
      'Take a snapshot and check that it is ready before any disk is deleted.',
      'Scan every day, ask once a week, and do nothing when the owner does not answer.',
      'Run the first weeks without any right to delete. Give it later, one folder at a time.',
    ],
    outcome: [
      'A weekly list, for each owner, of what they pay for and do not use. A disk they let go of can be restored from its snapshot for 90 days.',
      'One Terraform file that builds the jobs, the tables, the page and their rights in Google Cloud, for about $30 a month at list price in Iowa (us-central1). Nearly all of that is snapshots of deleted disks. The code of the jobs is yours to write.',
    ],
    overview: `
      <h2>Architecture Overview</h2>
      <p>Four small jobs on <strong>Cloud Run</strong> look for disks, addresses and machines that nobody uses, in AWS, Azure and Google Cloud. They ask the owner, and a <strong>person decides</strong>. Only then is a disk copied to a snapshot and deleted, or a machine stopped.</p>
      <h3>Who may delete what</h3>
      <p>The scan can only read. The clean-up job has no rights when you start. You give them to it for one Google Cloud folder after another, and they cover disks, and stopping machines. In AWS and Azure, and for addresses in any cloud, the owner does the last step.</p>
      <h3>What it does not look for</h3>
      <p>Idle load balancers and old snapshots need a check of your own, because Google has no recommendation for them. A machine that is busy but too large is not found either.</p>
    `,
    interactiveLabId: 'landing-zone-builder-output',
    whenNotToUse: [
      'Machines that live for minutes or days, like build machines. The scan looks back 30 days, so it does not see them as waste.',
      'Resources with no owner. There would be nobody to ask, so start with ownership tags.',
    ],
    finopsCostTraps: [
      costTrap(
        'Deleting the backup you needed',
        'A disk that is attached to nothing may be the only copy of something.',
        'Wait 30 days, respect a keep label, ask the owner, take a snapshot, and then delete.'
      ),
      costTrap(
        'Snapshots that pile up',
        'The snapshot taken before each deletion is billed too, for as long as it is kept.',
        'Give every one an end date when you take it. An archive snapshot is billed for 90 days at least, so an earlier date saves nothing.',
        'https://cloud.google.com/compute/disks-image-pricing'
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
