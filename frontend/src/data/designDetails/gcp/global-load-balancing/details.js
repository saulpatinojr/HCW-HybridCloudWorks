/**
 * The deep dive of Google Cloud's "Global Load Balancing": its services, its
 * Well-Architected assessment, how to build it and what it costs.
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
    id: 'load-balancer',
    name: 'Global external Application Load Balancer',
    icon: icon('networking'),
    steps: [1],
    summary:
      'The front door for the whole world. It has one address, takes the connection close to the user, and ends the TLS connection there.',
    settings: [
      'One IPv4 address for both regions, so your DNS record never changes when a region fails.',
      'TLS 1.2 or newer. Port 80 only sends the browser on to HTTPS.',
      'Google makes and renews the certificate. It asks for one DNS record as proof that the name is yours, and that record has to stay.',
      'With that record the certificate is ready before the first user arrives.',
      'Every HTTPS request goes to Cloud Logging, the refused ones too.',
    ],
    docs: {
      label: 'External Application Load Balancer overview',
      url: `${DOCS}/load-balancing/docs/https`,
    },
  },
  {
    id: 'url-map',
    name: 'URL map and backend services',
    icon: icon('networking'),
    steps: [3, 4],
    summary:
      'The URL map reads the path and picks a backend service. The backend service knows both regions and sends the request to the nearest one that is healthy.',
    settings: [
      '/api and everything below it goes to Cloud Run. All other paths go to the website on Compute Engine.',
      'When the servers of the nearest region are full, requests go over to the other region.',
      'A server that leaves gets 60 seconds to finish the requests it has.',
      'The two backend services are separate, so the website can fail over while the API stays where it is.',
    ],
    docs: {
      label: 'How requests are distributed',
      url: `${DOCS}/load-balancing/docs/https/request-distribution`,
    },
  },
  {
    id: 'cloud-armor',
    name: 'Google Cloud Armor',
    icon: icon('networking'),
    steps: [2],
    summary:
      'Checks each request before it reaches a region. One policy guards both the website and the API.',
    settings: [
      'Six rule sets from version 4.22 of the OWASP Core Rule Set, and one for Log4j and other named holes. A match gets the answer 403.',
      'Sensitivity 1 for the six, which holds the signatures least likely to match an honest request.',
      '600 requests a minute from one address, for each backend service. Google calls this limit approximate. More get the answer 429.',
      'It reads the first 64 KB of a request body, and looks into JSON.',
      'It does not see requests that Cloud CDN answers from its cache. A rule for those is an edge security policy, which this design does not have.',
    ],
    docs: {
      label: 'Security policy overview',
      url: `${DOCS}/armor/docs/security-policy-overview`,
    },
  },
  {
    id: 'cloud-cdn',
    name: 'Cloud CDN',
    icon: icon('networking'),
    steps: [5],
    summary:
      'Keeps copies of the website’s pictures, scripts, style sheets and other static files close to the users. The API has no cache.',
    settings: [
      'Static files are kept for an hour when your website says nothing else, and for a day at most.',
      'Pages and JSON are not kept unless your website asks for it. An answer that sets a cookie is never kept.',
      'When a file is too old and the website does not answer, users get the old copy for up to another hour.',
      'Signed URLs are optional: give Terraform a key, and Cloud CDN checks the signatures. Your website still has to refuse links without one.',
    ],
    docs: {
      label: 'What Cloud CDN caches',
      url: `${DOCS}/cdn/docs/caching`,
    },
  },
  {
    id: 'compute-engine',
    name: 'Compute Engine',
    icon: icon('compute-engine'),
    steps: [4],
    summary:
      'Runs the website, as one container on each server. Each region has a group of servers that repairs itself and grows with the load.',
    settings: [
      'Two e2-medium servers in each region, in different zones, growing to six when the average CPU passes 60%.',
      'The load balancer asks for /ready every 5 seconds and leaves a server after 2 failures. A second, slower check replaces it.',
      'No server has a public address, and none can reach the internet. They fetch the container over Google’s own network.',
      'A new version starts first, one server in each zone, and only then the old servers go.',
      'The system is Container-Optimized OS, with a checked boot. It does not update itself: a newer system means new servers.',
    ],
    docs: {
      label: 'Regional managed instance groups',
      url: `${DOCS}/compute/docs/instance-groups/regional-migs`,
    },
  },
  {
    id: 'cloud-run',
    name: 'Cloud Run',
    icon: icon('cloud-run'),
    steps: [4],
    summary:
      'Runs the API, with the same settings in both regions. The load balancer finds it through a serverless endpoint group in each region.',
    settings: [
      'One instance waits in each region and at most ten run. An instance has 1 vCPU and 512 MiB.',
      'Load balancer health checks do not work with Cloud Run. Its own readiness probe on /ready takes their place, every 10 seconds.',
      'A region counts as healthy while 60% or more of its instances pass the probe. This needs the waiting instance.',
      'It accepts traffic from the internet only through the load balancer. Its own run.app address is off.',
      'Cloud Run asks for no sign-in here, so your API has to check who is calling.',
    ],
    docs: {
      label: 'Cloud Run service health',
      url: `${DOCS}/run/docs/configuring/configure-service-health`,
    },
  },
];

const waf = gcpAssessment('2026-12-28', [
  gOperations(
    1,
    'partly',
    'Requests, health checks and network flows are logged, and both tiers grow by themselves. There is no target for the service, no load test and no alert.'
  ),
  gOperations(
    3,
    'partly',
    'The number of servers follows the load, everything has labels, and a budget sends emails. The size of a server was not measured, and there are no commitments.'
  ),
  gOperations(
    4,
    'partly',
    'Both regions come from the same Terraform lines, and servers are replaced one zone at a time. The pipeline that builds, tests and releases is yours to add.'
  ),
  gSecurity(
    1,
    'partly',
    'There are several layers, the servers run a small system from Google and have no public address. Google encrypts the way to the servers, but your container speaks plain HTTP, and the keys for stored data are Google’s.'
  ),
  gSecurity(
    2,
    'partly',
    'Only the load balancer reaches the servers and the API, and each part has a service account with few rights. Who the user is has to be checked by your own code.'
  ),
  gSecurity(
    3,
    'open',
    'A container runs as soon as you name it. Nothing scans it, checks who built it, or stops one that nobody approved.'
  ),
  gSecurity(
    4,
    'open',
    'The logs an investigation needs are there. Nothing reads them, looks for patterns in them or tells somebody.'
  ),
  gSecurity(
    7,
    'partly',
    'You choose both regions, and requests and network flows are logged. A request can be answered on another continent, so check that against the rules for your data first.'
  ),
  gReliability(
    1,
    'partly',
    'The load balancer logs the result and the time of every request, which is close to what users see. No trace follows a request through your code.'
  ),
  gReliability(
    2,
    'open',
    'No target says how often the service may fail or how long a failover may take, so nobody can say if two regions are too many or too few.'
  ),
  gReliability(
    3,
    'met',
    'Two regions serve all the time and share nothing but the load balancer. Each has servers in two zones or more, and failed servers and regions are left out by themselves.'
  ),
  gReliability(
    4,
    'met',
    'The website and the API add and remove copies on their own. No copy keeps data, as long as your code does not either.'
  ),
  gReliability(
    5,
    'partly',
    'Health checks, requests and network flows are logged and measured. A whole region can fail and come back without an alert.'
  ),
  gReliability(
    6,
    'partly',
    'One address cannot send without limit, attacks stop before they reach a region, and old copies of files stay available. Retries and simpler answers are up to your code.'
  ),
  gReliability(
    7,
    'open',
    'The steps on this page describe one drill. Nothing repeats it, and there is no recovery time to compare it with.'
  ),
  gCost(
    1,
    'partly',
    'The load balancer, the cache and Cloud Run are run by Google. The website is on servers that you look after, and no cost for each user is worked out.'
  ),
  gCost(
    3,
    'partly',
    'The number of servers and instances follows the demand, and cached files need neither. The size of a server is a guess until you measure.'
  ),
  gCost(
    4,
    'partly',
    'CPU and requests are measured, so waste can be found. Every request is logged, which is good for finding a fault and costs more than a sample.'
  ),
  gPerformance(
    1,
    'open',
    'After a failure one region has to carry everybody. Nothing here checks that your quotas allow that, or tests it under load.'
  ),
  gPerformance(
    2,
    'partly',
    'Servers follow the CPU and Cloud Run follows the requests, each up to a limit. Predictive autoscaling and known busy days are not planned for.'
  ),
  gPerformance(
    3,
    'met',
    'The website and the API are separate, talk over HTTP and scale on their own. One can be replaced without the other.'
  ),
  gPerformance(
    4,
    'open',
    'There is no target for speed and no alert when it drops. The numbers for both are in the logs.'
  ),
  gSustainability(
    1,
    'met',
    'Google marks both default regions as low in carbon: Iowa ran on 88% carbon-free energy and Belgium on 79%, on the day this was checked. Look again if you change a region.'
  ),
  gSustainability(
    3,
    'partly',
    'Both regions serve users, so none stands idle as a spare. Two servers and one instance still wait in each of them at night.'
  ),
  gSustainability(
    5,
    'met',
    'The only data here is logs, which are deleted after 30 days. Nothing is copied between the regions.'
  ),
  gSustainability(
    6,
    'open',
    'Google can show the carbon footprint of the project. This design does not export it or set a goal for it.'
  ),
]);

const deploymentSteps = [
  'Put your website and your API into containers that listen on port 8080 and answer /ready with 200 when they can work. The two samples from Google are enough for a first try.',
  'Make sure that neither keeps data or sessions of its own, and that both regions can reach your data. This design holds none.',
  'Save the file as main.tf and fill in its variables. Use a test name such as test.example.com first. In a new project, enable the Service Usage API and the Cloud Resource Manager API before you start.',
  'Run terraform apply. Then make the DNS record in the output certificate_dns_record, and leave it in place. Wait until the certificate is active in Certificate Manager.',
  'Make a DNS record of type A for the name, with the address from the output. Then open the name in a browser, once as it is and once with /api at the end.',
  'Add a script tag to the address and check that the answer is 403. Give Cloud Armor and the certificate some minutes after the first apply.',
  'Practice losing the website in one region. In the console, turn off the autoscaling of its instance group and set the number of servers to 0. Keep opening the page, and write down how long it takes until the other region answers. Then run terraform apply to put it back.',
  'Practice losing the API too: deploy a version in one region that answers /ready with an error, and watch where the requests go.',
  'Before real users arrive, look up your quotas for CPUs and Cloud Run in both regions. Each has to be able to carry everybody. Then change domain_name to the real name.',
];

const costAnalysis = {
  region: 'Iowa (us-central1)',
  checkedOn: '2026-12-28',
  source: GCP_PRICES,
  lines: [
    costLine(
      'Load balancer, always on',
      HOURS,
      'hours',
      0.025,
      'One price for up to five forwarding rules. This design has two.'
    ),
    costLine(
      'Data through the load balancer',
      210,
      'GiB',
      0.008,
      'What the cache does not answer.'
    ),
    costLine('Servers in Iowa, 2 e2-medium', 2 * HOURS, 'server hours', 0.03350571),
    costLine('Servers in Belgium, 2 e2-medium', 2 * HOURS, 'server hours', 0.03685773),
    costLine('Server disks, 4 of 20 GiB', 80, 'GiB', 0.1),
    costLine(
      'Cloud Run, two waiting instances',
      78.84,
      'blocks of 100,000 vCPU-seconds or GiB-seconds',
      0.25,
      'One instance in each region, day and night, with 1 vCPU and half a GiB.'
    ),
    costLine(
      'Cloud Run, CPU at work',
      2.5,
      'blocks of 100,000 vCPU-seconds',
      2.4,
      'Two million requests of a tenth of a second, one at a time, and the readiness probes.'
    ),
    costLine('Cloud Run, memory at work', 1.25, 'blocks of 100,000 GiB-seconds', 0.25),
    costLine('Cloud Run requests', 2, 'million', 0.4),
    costLine('Cloud Armor policy', HOURS, 'hours', 0.006849315, 'About $5 a month.'),
    costLine(
      'Cloud Armor rules, 9 of them',
      9 * HOURS,
      'rule hours',
      0.001369863,
      'About $1 a month for each, the default rule included.'
    ),
    costLine(
      'Cloud Armor requests',
      10,
      'million',
      0.75,
      'All requests are counted here, which is the most it can be.'
    ),
    costLine('Cloud CDN lookups', 800, 'blocks of 10,000', 0.0075),
    costLine('Files sent from the cache', 300, 'GiB', 0.08),
    costLine('Everything else sent to users', 200, 'GiB', 0.12),
    costLine('Logs of the load balancer', 20, 'GiB', 0.5, 'About 2 KB for each request.'),
  ],
  assumptions: [
    'A small site: two servers day and night in each region, eight million requests to the website and two million to the API in a month.',
    'The cache answers six million of them and sends 300 of the 500 GiB.',
    'Users in North America and Europe. Sending to other places costs more.',
    'Only the servers cost more in Belgium. The other lines had the same price in both regions on that day.',
    'Under a dollar each, so not listed: filling the cache, the network flow logs and storing the containers. The certificate is free.',
    'The free amounts that Google gives each month are not taken off. For logs that would be 50 GiB, which is more than this example writes.',
    'On-demand prices in US dollars, before tax and before any discount you have.',
  ],
  optimizations: [
    'Move the website to Cloud Run too, if it can start quickly. The four servers and their disks are almost half of this bill.',
    'Buy a commitment for the servers that always run, once their size has settled.',
    'Let your website mark more files as cacheable. A GiB from the cache costs $0.08 in place of $0.12, and needs no server.',
    'Log a sample of the requests to the website, by lowering sample_rate. You then see only a part of the refused requests.',
    'In a test copy, build it for a day, practice the failover, and remove it with terraform destroy.',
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
