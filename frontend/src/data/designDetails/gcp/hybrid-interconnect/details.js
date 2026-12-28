/**
 * The deep dive of "Hybrid Interconnect": its services, its Well-Architected
 * assessment, how to build it and what it costs.
 *
 * Loaded only when somebody opens the design (see ../../index.js). What every
 * field means: docs/content/design-details.md.
 */
import terraformCode from './main.tf?raw';
import {
  GCP_PRICES,
  GCP_TERRAFORM_CHECKED,
  HOURS,
  costLine,
  gCost,
  gOperations,
  gPerformance,
  gReliability,
  gSecurity,
  gSustainability,
  gcpAssessment,
  iconsOf,
} from '@/lib/designDetails/authoring';

const DOCS = 'https://docs.cloud.google.com';
const icon = iconsOf('gcp');

// The `steps` of a service are the numbers of "How it works" it takes part in.
const serviceDetails = [
  {
    id: 'dedicated-interconnect',
    name: 'Dedicated Interconnect',
    icon: icon('networking'),
    steps: [1, 2],
    summary:
      'Four private lines between your routers and Google, two in each of two metros. A person orders them, because each one needs a cable in a building.',
    settings: [
      'Four connections of 10 Gbps. In each metro, one is in zone 1 and one in zone 2, so planned maintenance doesn’t take both.',
      'The Terraform file does not order them. You give it their names, and it puts a VLAN attachment of 10 Gbps on each.',
      'Nothing on the lines is encrypted unless you turn on MACsec, which costs nothing extra. At 10 Gbps only some locations have it, and you choose it when you order.',
      'BFD is on, so a dead line is noticed in about five seconds in place of sixty. Your routers have to support it.',
      'Google advises keeping the connections in a project of their own, apart from the network.',
    ],
    docs: {
      label: 'The 99.99% layout for Dedicated Interconnect',
      url: `${DOCS}/network-connectivity/docs/interconnect/tutorials/dedicated-creating-9999-availability`,
    },
  },
  {
    id: 'cloud-router',
    name: 'Cloud Router',
    icon: icon('networking'),
    steps: [1, 3, 4],
    summary:
      'Exchanges routes with your routers over BGP, so traffic moves to another path by itself when one fails. There is one in each region.',
    settings: [
      'One in us-east4 and one in us-central1, each with two VLAN attachments. The one in us-central1 also serves the VPN.',
      'Both have the BGP number 64514. Your routers use a different one.',
      'Routes over the lines are announced with priority 100, and over the VPN with 10200. The lower number wins.',
      'The gap is that wide because Google adds up to 9999 for reaching another region. A smaller gap could send traffic over the VPN while a line still works.',
      'Your router has to do the same in the other direction: announce its ranges over the VPN with a MED of 10200.',
    ],
    docs: {
      label: 'Which priorities to use',
      url: `${DOCS}/network-connectivity/docs/router/how-to/updating-priority`,
    },
  },
  {
    id: 'ha-vpn',
    name: 'HA VPN',
    icon: icon('networking'),
    steps: [4],
    summary:
      'The backup path, encrypted and over the internet. It is up all the time, and it also carries the traffic until your lines are ready.',
    settings: [
      'Two tunnels, one from each interface of the gateway, to the public address of edge router 2.',
      'IKEv2 only, with a long key of its own for each tunnel.',
      'Each tunnel carries roughly 1 to 3 Gbps. That is far less than the lines, so decide what may wait on a bad day.',
      'Google’s 99.99% is for its own end. Your router and your internet line are still single points.',
    ],
    docs: {
      label: 'HA VPN topologies',
      url: `${DOCS}/network-connectivity/docs/vpn/concepts/topologies`,
    },
  },
  {
    id: 'shared-vpc',
    name: 'Shared VPC',
    icon: icon('networking'),
    steps: [3, 5],
    summary:
      'One network in a host project that the other projects use. The lines, the routers and the firewall are managed once, by one team.',
    settings: [
      'Global dynamic routing, so both regions are reachable over every line. The 99.99% layout asks for it.',
      'Each team gets the right to use one subnet, and not the whole network.',
      'From the data center, only HTTPS and ICMP come in. ICMP carries the message that a packet is too large for the path.',
      'Both subnets keep flow logs of one connection in ten.',
      'It needs an organization. Whoever runs the file needs the Shared VPC Admin role there.',
    ],
    docs: {
      label: 'Shared VPC',
      url: `${DOCS}/vpc/docs/shared-vpc`,
    },
  },
  {
    id: 'compute-engine',
    name: 'Compute Engine',
    icon: icon('compute-engine'),
    steps: [5],
    summary:
      'The servers of the team in service project 1. The file gives them a subnet and the right to use it. The servers are for the team to create.',
    settings: [
      'A /20 range in us-east4, with private access to Google’s APIs.',
      'The team’s group and Google’s own account for groups of servers may use the subnet, and nobody else.',
      'A server needs no public address to talk to the data center.',
    ],
    docs: {
      label: 'Provision Shared VPC',
      url: `${DOCS}/vpc/docs/provisioning-shared-vpc`,
    },
  },
  {
    id: 'gke',
    name: 'Google Kubernetes Engine (GKE)',
    icon: icon('gke'),
    steps: [5],
    summary:
      'The cluster of the team in service project 2. The file prepares its subnet and its rights. The cluster is for the team to create.',
    settings: [
      'A /20 range in us-central1 for nodes, a /16 for pods and a /20 for services.',
      'Your data center hears the ranges of pods and services too, so none of them may overlap with yours.',
      'GKE’s account may use the subnet and set up the cluster’s network. It may not change the firewall, so the network team adds the rules a cluster asks for.',
    ],
    docs: {
      label: 'GKE with Shared VPC',
      url: `${DOCS}/kubernetes-engine/docs/how-to/cluster-shared-vpc`,
    },
  },
];

const waf = gcpAssessment('2026-12-28', [
  gOperations(
    1,
    'open',
    'Google measures the lines and the tunnels, but no target is set, there is no dashboard, and nothing tests how much the paths can carry.'
  ),
  gOperations(
    2,
    'open',
    'When a line goes down, the others take over and tell nobody. There is no runbook, and the only email this design sends is about the budget.'
  ),
  gOperations(
    3,
    'partly',
    'A budget and a label cover what the file builds. The lines have a fixed size, and no rule says which team pays which part.'
  ),
  gOperations(
    4,
    'partly',
    'The Google Cloud side is one file that you can review. No pipeline tests a change to it, and your routers are set up by hand.'
  ),
  gSecurity(
    1,
    'partly',
    'The paths are private, the firewall lets in two kinds of traffic, and the VPN is encrypted. The lines are not until you turn on MACsec.'
  ),
  gSecurity(
    2,
    'partly',
    'Each team may use one subnet only. But a computer is trusted for being in the data center: it can open HTTPS to every shared address, and nothing asks who it is.'
  ),
  gSecurity(
    3,
    'partly',
    'The network is written as code, and rights are given for each subnet. No organization policy stops a team from building a way around it, and nothing scans a change first.'
  ),
  gSecurity(
    4,
    'open',
    'Flow and firewall logs are kept, but nothing reads them for signs of an attack, and nobody tries the defenses.'
  ),
  gReliability(
    2,
    'partly',
    'The layout is the one Google asks for before it promises 99.99%, and the page gives its price. No target is set for the whole path, with your routers in it.'
  ),
  gReliability(
    3,
    'partly',
    'Two metros, two zones in each, two regions and a VPN behind them. All of it ends in one data center, and the VPN ends at one router.'
  ),
  gReliability(
    4,
    'partly',
    'Google runs the routers and the VPN gateway. A line does not grow with the traffic: a larger one has to be ordered.'
  ),
  gReliability(
    5,
    'partly',
    'Flow logs and firewall logs are on. There is no alert on a line, on a BGP session or on a tunnel, so a lost line can stay unseen until the next one goes.'
  ),
  gReliability(
    6,
    'open',
    'When only the VPN is left, there is far less room. Nothing decides which traffic goes first.'
  ),
  gReliability(
    7,
    'open',
    'The build steps have you take each path down once. Nothing repeats that test, and no recovery time is written down to compare it with.'
  ),
  gCost(
    1,
    'partly',
    'The page says when a VPN or a partner’s smaller line is enough. What an hour without the lines costs your business is for you to weigh.'
  ),
  gCost(
    2,
    'partly',
    'Every line of the cost is on this page, with its price. There is one label and no report for the teams that share the network.'
  ),
  gCost(
    3,
    'partly',
    'All projects share the lines, the routers and the VPN, and a budget watches them. The four lines are large for the traffic of the example month.'
  ),
  gCost(
    4,
    'open',
    'Nothing here looks at how full the lines are, so nobody hears when two would do or when four are too few.'
  ),
  gPerformance(
    1,
    'partly',
    'Two of the four lines can carry the traffic of all four when each stays under half full. No alert says when that stops being true.'
  ),
  gPerformance(
    2,
    'open',
    'Lines and attachments have a fixed size. A peak that is larger than they are has to wait.'
  ),
  gPerformance(
    3,
    'met',
    'Lines, network and workloads are separate parts in separate projects. A team can change its servers without touching a line, and a line can be replaced without telling the teams.'
  ),
  gPerformance(
    4,
    'open',
    'No goal is set for delay or speed, and none for how slow the VPN may be while it stands in.'
  ),
  gSustainability(
    1,
    'partly',
    'Google marks us-central1 as a low-carbon region and does not mark us-east4. The choice here follows the metros of the lines.'
  ),
  gSustainability(
    3,
    'open',
    'Four lines and a VPN run all day, whatever passes over them. That is the price of a backup, and no part of it can shrink.'
  ),
]);

const deploymentSteps = [
  'Start with the lines, because they take the longest. In the Google Cloud console, order four connections of 10 Gbps: two in Ashburn and two in Council Bluffs, one in zone 1 and one in zone 2 each time. Say now if you want MACsec.',
  'Google emails a letter (LOA-CFA) for each connection. Send it to your vendor or the building, who then runs the cable. Google tests the light and the link with you, and starts to bill a connection when its tests have passed.',
  'While you wait, get the Shared VPC Admin and Project IAM Admin roles in your organization, and turn on the Cloud Resource Manager API in the four projects.',
  'Save the file as main.tf, fill in its variables, and leave vlan_attachments empty. Check that no range overlaps with your own network, then run terraform apply.',
  'Set up the VPN on edge router 2 with the addresses in the outputs vpn_gateway_addresses and vpn_bgp_sessions and your two keys. Have it announce its ranges with a MED of 10200. From here on, the VPN carries the traffic.',
  'When the connections are ready, put the name, the region and a VLAN number of each into vlan_attachments and apply again. The two in Ashburn go to us-east4, the two in Council Bluffs to us-central1.',
  'Set up both routers with the output interconnect_bgp_sessions, with BFD, and with the same ranges and the same MED of 100 on every line.',
  'If you ordered MACsec, make its keys in the console, set them on your routers, and then turn it on for each connection.',
  'Take each line down in turn, then all four, and check each time that traffic still flows and that the VPN is used only at the end. Repeat this at least once a year.',
  'Add alerts on the lines, the BGP sessions, the tunnels, and on any line that is more than half full. Decide who gets them. The file sets up none.',
];

const costAnalysis = {
  region: 'Iowa (us-central1)',
  checkedOn: '2026-12-28',
  source: GCP_PRICES,
  lines: [
    costLine(
      'Dedicated Interconnect, four connections of 10 Gbps',
      4 * HOURS,
      'connection hours',
      2.328,
      'You order these yourself. They cost the same whether you use them or not.'
    ),
    costLine(
      'VLAN attachments, four of 10 Gbps',
      4 * HOURS,
      'attachment hours',
      0.1,
      'The price is the same from 50 Mbps to 10 Gbps, and the same in both regions.'
    ),
    costLine(
      'Data sent to your data center over the lines',
      4000,
      'GiB',
      0.02,
      'Between places in the United States and Canada. Data coming in is free.'
    ),
    costLine('HA VPN, two tunnels', 2 * HOURS, 'tunnel hours', 0.05),
    costLine(
      'Flow and firewall logs',
      10,
      'GiB',
      0.5,
      'Half of the price is for making them, half for keeping them for 30 days.'
    ),
  ],
  assumptions: [
    'A month in which 4,000 GiB go to the data center, all over the lines, and 10 GiB of network logs are kept.',
    'Not included, and often a large part: the cable from your building to each metro, the cross connect inside it, and your routers. Your vendor and the building set those prices.',
    'No traffic over the VPN. What it sends out is billed at the internet price, $0.12 a GiB to North America for the first TiB.',
    'No traffic from one Google Cloud region to the other. Each GiB of it would cost $0.02 more.',
    'The servers and the cluster in the service projects are not part of this design.',
    'List prices in US dollars, before tax and before any discount you have.',
  ],
  optimizations: [
    'Two connections in one metro cost half as much, about $3,540 a month less. Google then promises 99.9% in place of 99.99%.',
    'When you need less than 10 Gbps, ask a partner for a smaller connection. The partner’s own price comes on top of Google’s.',
    'Start with the VPN alone. It is ready in a day, and it shows how much traffic there really is.',
    'Run chatty workloads in the region where their data lands, so that nothing crosses between regions.',
  ],
};

export default {
  serviceDetails,
  waf,
  terraformCode,
  terraformChecked: GCP_TERRAFORM_CHECKED,
  deploymentSteps,
  costAnalysis,
};
