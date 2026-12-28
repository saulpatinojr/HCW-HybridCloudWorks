/**
 * The deep dive of "Hybrid Connectivity": its services, its Well-Architected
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
    id: 'direct-connect',
    name: 'AWS Direct Connect',
    icon: icon('direct-connect'),
    steps: [1],
    summary:
      'Two private lines from your router to AWS, in two different buildings. A person orders them, because each one needs a cable between two pieces of equipment.',
    settings: [
      'Two dedicated connections of 10 Gbps, one in each Direct Connect location.',
      '10 Gbps is the smallest size that can have MACsec, which encrypts the line itself. The location has to support it too.',
      'The Terraform file does not order the lines. You give it their IDs, and it puts a transit virtual interface on each.',
      'The VLAN number and the two addresses of each BGP session are yours to choose.',
      'You don’t need MACsec and move little data? Ask a Direct Connect partner for a hosted connection, from 50 Mbps.',
    ],
    docs: {
      label: 'MACsec on Direct Connect',
      url: `${DOCS}/directconnect/latest/UserGuide/MACsec.html`,
    },
  },
  {
    id: 'direct-connect-gateway',
    name: 'AWS Direct Connect gateway',
    icon: icon('direct-connect-gateway'),
    steps: [2],
    summary:
      'Joins the two lines to the transit gateway. It is where you say which address ranges your data center hears from AWS.',
    settings: [
      'Its BGP number is 64512. The transit gateway has 64513, because the two may not be the same.',
      'It announces the three VPC ranges one by one, exactly as the VPN does. One wider range would make your router prefer the VPN.',
      'SiteLink is off, so the two lines do not pass traffic from one to the other.',
    ],
    docs: {
      label: 'Direct Connect gateways and transit gateways',
      url: `${DOCS}/directconnect/latest/UserGuide/direct-connect-transit-gateways.html`,
    },
  },
  {
    id: 'transit-gateway',
    name: 'AWS Transit Gateway',
    icon: icon('transit-gateway'),
    steps: [2, 3, 4],
    summary:
      'The hub in the middle. Every VPC, the lines and the VPN meet here, and its route tables decide who can reach whom.',
    settings: [
      'Four route tables: production, non-production, shared services, and one for what comes from the data center.',
      'Production and non-production reach the shared VPC and the data center. They have no route to each other.',
      'The default route table is off, so a new attachment reaches nothing until you say so.',
      'When both paths offer the same range, it takes the one from Direct Connect.',
    ],
    docs: {
      label: 'How transit gateways choose a route',
      url: `${DOCS}/vpc/latest/tgw/how-transit-gateways-work.html`,
    },
  },
  {
    id: 'vpc',
    name: 'Amazon VPC',
    icon: icon('vpc'),
    steps: [3],
    summary:
      'Three networks: production, non-production and shared services. None has a way to or from the internet.',
    settings: [
      'A /20 range for each, with two subnets for workloads in two availability zones.',
      'Two small /28 subnets hold only the connection to the transit gateway, as AWS advises.',
      'The security group that every VPC starts with is emptied, so each workload needs one of its own.',
      'The ranges must not overlap with your data center or with each other.',
    ],
    docs: {
      label: 'Design advice for transit gateways',
      url: `${DOCS}/vpc/latest/tgw/tgw-best-design-practices.html`,
    },
  },
  {
    id: 'site-to-site-vpn',
    name: 'AWS Site-to-Site VPN',
    icon: icon('site-to-site-vpn'),
    steps: [4],
    summary:
      'The backup path, encrypted and over the internet. It is up all the time, and it also carries the traffic until your lines are ready.',
    settings: [
      'Two tunnels to your router, of up to 1.25 Gbps each. That is far less than the lines, so decide what may wait on a bad day.',
      'It exchanges routes over BGP, so nobody has to switch anything.',
      'IKEv2 and AES-256 only.',
      'AWS makes the two keys and keeps them in AWS Secrets Manager, not in the Terraform state.',
    ],
    docs: {
      label: 'Tunnel options',
      url: `${DOCS}/vpn/latest/s2svpn/VPNTunnels.html`,
    },
  },
  {
    id: 'route-53-resolver',
    name: 'Amazon Route 53 VPC Resolver',
    icon: icon('route-53-resolver'),
    steps: [5],
    summary:
      'Lets each side find the names of the other. Your data center can ask for names in AWS, and the VPCs can ask for names in Active Directory.',
    settings: [
      'An inbound and an outbound endpoint in the shared VPC, each with an address in two availability zones.',
      'The addresses are fixed, so you can write them into the forwarders of your DNS servers.',
      'One rule sends questions about your corporate domain to those servers, for all three VPCs.',
      'One private hosted zone holds the names of the workloads in AWS.',
      'Port 53 is open to your data center only, and the way out leads to your DNS servers only.',
    ],
    docs: {
      label: 'DNS between VPCs and your network',
      url: `${DOCS}/Route53/latest/DeveloperGuide/resolver-overview-DSN-queries-to-vpc.html`,
    },
  },
];

const waf = awsAssessment('2026-12-28', [
  ops(
    2,
    'Learn from what you measure',
    'open',
    'AWS measures the lines, the tunnels and the hub. No goal is set for them, and there is no dashboard.'
  ),
  ops(
    3,
    'Change it through a pipeline',
    'partly',
    'The AWS side is in one file that you can review. No pipeline tests a change to it, and your router is set up by hand.'
  ),
  ops(
    4,
    'Lower the risk of a release',
    'open',
    'A wrong route reaches every VPC at once. There is no test network to try it in first.'
  ),
  ops(
    6,
    'Respond to events',
    'open',
    'When a line goes down, the VPN takes over and tells nobody. The only email this design sends is about the budget.'
  ),
  sec(
    1,
    'Run the workload securely',
    'partly',
    'AWS runs the hub, and the network rules are written as code. Production and non-production share one account here, where AWS advises an account for each.'
  ),
  sec(
    2,
    'Manage who signs in',
    'partly',
    'The VPN keys are made by AWS and kept in Secrets Manager. They, the MACsec keys and the BGP passwords live long, and nothing changes them on a schedule.'
  ),
  sec(
    4,
    'Detect security events',
    'open',
    'No flow log, VPN log or DNS log is kept, so you could not say afterward who talked to whom.'
  ),
  sec(
    5,
    'Protect the network',
    'partly',
    'Each kind of traffic has a route table of its own, and DNS is open only where it has to be. No firewall looks at what passes between the data center and the VPCs.'
  ),
  sec(
    9,
    'Protect data in transit',
    'partly',
    'The VPN is encrypted from end to end. The lines are only once you have set up MACsec, and that covers the line and not the way behind your router. DNS questions are sent in the clear inside both.'
  ),
  rel(
    1,
    'Know the service limits',
    'partly',
    'The three VPC ranges are far from the limit of 200. Your router may announce 100 routes on each line unless you raise that number, and nothing here watches it.'
  ),
  rel(
    2,
    'Plan the network',
    'partly',
    'Two lines in two buildings and a VPN behind them. All three end at one router in one data center, so that router is still a single point.'
  ),
  rel(
    6,
    'Monitor the resources',
    'open',
    'There is no alarm on a line, on a BGP session or on a tunnel. You can lose the first line for weeks and only notice when the second one goes.'
  ),
  rel(
    7,
    'Adapt to demand',
    'partly',
    'The transit gateway grows with your traffic. A line has a fixed size, and a larger one has to be ordered.'
  ),
  rel(
    10,
    'Isolate faults',
    'met',
    'On the AWS side, every VPC and both DNS endpoints are in two availability zones, and the lines arrive in two buildings. The networks are kept apart from each other.'
  ),
  rel(
    11,
    'Withstand a failed part',
    'partly',
    'BGP moves the traffic by itself, and the VPN is up before it is needed. It carries far less than the lines, and nobody is told that it is in use.'
  ),
  rel(
    12,
    'Test reliability',
    'open',
    'The build steps have you take each path down once. Nothing repeats that test, and a backup nobody tries can stop working unseen.'
  ),
  rel(
    13,
    'Plan for a disaster',
    'open',
    'There is one region and one data center. No plan says what happens when either is gone.'
  ),
  perf(
    1,
    'Agree on what is fast enough',
    'open',
    'No target is set for delay or speed, and none for how slow the VPN may be while it stands in.'
  ),
  perf(
    4,
    'Choose the network',
    'partly',
    'Private lines carry the daily traffic and a VPN stands behind them. Large packets, which the lines could carry, are left off, and nothing is adjusted from measurements.'
  ),
  costs(
    1,
    'Manage the money',
    'partly',
    'A budget emails you at 80% spent and at 100% forecast. The bill of whoever brings the cable to you is not in it.'
  ),
  costs(
    2,
    'Watch cost and use',
    'partly',
    'Everything the file builds has a Project tag. The hub is shared, and no rule says which team pays which part.'
  ),
  costs(
    4,
    'Plan for data transfer',
    'met',
    'Every path has its price on this page for an example month. The lines send data out for $0.02 a GB, which is less than the internet costs.'
  ),
  costs(
    5,
    'Weigh cost when choosing services',
    'partly',
    'The page says when a VPN alone is enough and when a smaller line will do. What the cable, the building and the router cost is for you to add.'
  ),
  costs(
    6,
    'Pick the right size',
    'partly',
    'The lines are 10 Gbps because MACsec needs that, not because of the traffic. The example month fills only a small part of them.'
  ),
  costs(
    8,
    'Match supply to demand',
    'open',
    'Lines, attachments and DNS endpoints cost the same in a quiet month as in a busy one.'
  ),
  sus(
    2,
    'Provision only what you use',
    'open',
    'Two large lines and a VPN run all day, whatever passes over them. That is the price of a backup, and no part of it can shrink.'
  ),
  sus(
    3,
    'Use resources well',
    'partly',
    'Three VPCs share one hub, one pair of lines and one pair of DNS endpoints. The lines themselves are mostly idle.'
  ),
]);

const deploymentSteps = [
  'Start with the lines, because they take the longest. In the Direct Connect console, order two dedicated connections of 10 Gbps with the connection wizard and its High Resiliency level. Choose two locations and a port that supports MACsec.',
  'Download the letter (LOA-CFA) for each connection and send it to your network provider or to the operator of the building, who then runs the cable. A port is billed from the day it is up, or 90 days after the letter, whichever comes first.',
  'While you wait, save the file as main.tf, fill in its variables, and leave direct_connect_circuits empty. Check that no VPC range overlaps with your own network, then run terraform apply.',
  'Set up the VPN on your router. The two tunnel addresses are in the output, and the keys are in the secret that vpn_keys_secret names. Your router has to start the tunnels. From here on, the VPN carries the traffic.',
  'In Active Directory DNS, add a conditional forwarder for the AWS domain to the two addresses in dns_forwarders. Let questions on port 53 from the shared VPC reach those DNS servers. Then look up one name from each side.',
  'When the lines are up, set up MACsec on both ends: give each connection its key in the Direct Connect console, set the same key on your router, and then set the encryption mode to must_encrypt.',
  'Put the ID, the VLAN and the two BGP addresses of each line into direct_connect_circuits and apply again. Take the router configuration from the console, because it also holds the BGP password.',
  'Tell your router to prefer Direct Connect over the VPN, for example with a higher local preference. AWS does that on its side, but not on yours. Also stop your router from passing traffic between the production and non-production ranges, because the hub can’t see that.',
  'Take the lines down one after the other with the Direct Connect failover test, and check each time that traffic and names still work. Repeat this at least once a year.',
  'Add alarms on the state of both connections, their BGP sessions and both tunnels, and decide who gets them. The file sets up none.',
];

const costAnalysis = {
  region: 'US East (N. Virginia)',
  checkedOn: '2026-12-28',
  source: AWS_PRICES,
  lines: [
    costLine(
      'Direct Connect ports, two of 10 Gbps',
      2 * HOURS,
      'port hours',
      2.25,
      'You order these yourself. They cost the same whether you use them or not.'
    ),
    costLine(
      'Data sent to your data center over Direct Connect',
      4000,
      'GB',
      0.02,
      'To a location in the contiguous United States. Data coming in is free.'
    ),
    costLine(
      'Transit Gateway attachments',
      5 * HOURS,
      'attachment hours',
      0.05,
      'Three VPCs, the Direct Connect gateway and the VPN.'
    ),
    costLine(
      'Data through the transit gateway',
      10000,
      'GB',
      0.02,
      '4,000 GB from the VPCs and 6,000 GB from the data center.'
    ),
    costLine('Site-to-Site VPN connection', HOURS, 'hours', 0.05),
    costLine('Public addresses of the two tunnels', 2 * HOURS, 'address hours', 0.005),
    costLine('Resolver endpoints, two with two addresses each', 4 * HOURS, 'address hours', 0.125),
    costLine('DNS questions through the endpoints', 5, 'million', 0.4),
    costLine('Private hosted zone', 1, 'zone', 0.5),
  ],
  assumptions: [
    'A month in which 4,000 GB go to the data center and 6,000 GB come from it, all over Direct Connect, with 5 million DNS questions.',
    'Not included, and often a large part: the cable from your building to the Direct Connect location, the cross connect inside it, and your router. Your provider and the building set those prices.',
    'No traffic between the VPCs. Each GB of it would cost $0.02 more.',
    'Under a dollar, so not listed: the secret with the VPN keys.',
    'The workloads in the VPCs are not part of this design.',
    'List prices in US dollars, before tax and before any discount you have.',
  ],
  optimizations: [
    'Order 1 Gbps ports if you can do without MACsec. Two of them cost $438 a month in place of $3,285.',
    'Ask a Direct Connect partner for hosted connections when you need less than 1 Gbps. They start at $0.03 an hour for 50 Mbps.',
    'Use one VPC for several small workloads. Each attachment you save is about $37 a month.',
    'Keep one pair of DNS endpoints for all VPCs, as here. A pair in each VPC would cost $365 a month each time.',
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
