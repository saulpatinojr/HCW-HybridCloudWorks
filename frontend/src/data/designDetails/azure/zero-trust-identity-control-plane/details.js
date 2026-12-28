/**
 * The deep dive of "Zero Trust Identity Control Plane": its services, its
 * Well-Architected assessment, how to build it and what it costs.
 *
 * What every field means: docs/content/design-details.md.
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

const LEARN = 'https://learn.microsoft.com/en-us';
const icon = iconsOf('azure');

// The `steps` of a service are the numbers of "How it works" it takes part in.
const serviceDetails = [
  {
    id: 'conditional-access',
    name: 'Microsoft Entra Conditional Access',
    icon: icon('conditional-access'),
    steps: [1],
    summary:
      'Asks three things at every sign-in: is this a strong sign-in, is this a device you manage, and does anything look wrong right now?',
    settings: [
      'Everyone signs in with a method that cannot be phished: a passkey or security key, Windows Hello for Business, or a certificate.',
      'Everyone uses a device that Microsoft Intune calls compliant, or one joined to your own Active Directory as well.',
      'A sign-in with medium or high risk has to prove itself again, with the same strong method.',
      'All three start in report-only mode. They write down what they would do and block nobody until you change one variable.',
      'In report-only mode the device policy skips Macs and phones, which would otherwise ask for a certificate again and again.',
    ],
    docs: {
      label: 'What is Conditional Access?',
      url: `${LEARN}/entra/identity/conditional-access/overview`,
    },
  },
  {
    id: 'emergency-accounts',
    name: 'Emergency access accounts',
    icon: icon('alerts'),
    steps: [1],
    summary:
      'Two accounts that no policy can lock out, for the day a policy locks out everybody else. Nobody uses them for daily work.',
    settings: [
      'You make them by hand, each with a passkey of its own, so their credentials are never in Terraform.',
      'They are in one group, and that group is left out of all three policies.',
      'They are the only accounts that stay Global Administrator all the time.',
      'Every five minutes an alert looks for a sign-in by either one, and emails the people you name.',
    ],
    docs: {
      label: 'Manage emergency access accounts',
      url: `${LEARN}/entra/identity/role-based-access-control/security-emergency-access`,
    },
  },
  {
    id: 'pim',
    name: 'Privileged Identity Management (PIM)',
    icon: icon('entra-privileged-identity-management'),
    steps: [2],
    summary:
      'Operators have no rights until they ask for a role. Somebody else says yes, and the role goes away by itself.',
    settings: [
      'Two Azure roles can be asked for: Contributor and User Access Administrator, on the subscription.',
      'A request needs a reason and an approver, and lasts four hours at most.',
      'Two Microsoft Entra roles can be asked for as well. Their approval and time limit are set by hand, because Terraform cannot.',
      'The right to ask for an Azure role ends after 180 days, so somebody has to confirm who still needs it.',
      'A role given outside PIM does not expire. Look for those before you call it done.',
    ],
    docs: {
      label: 'What is Privileged Identity Management?',
      url: `${LEARN}/entra/id-governance/privileged-identity-management/pim-configure`,
    },
  },
  {
    id: 'workload-identity-federation',
    name: 'Workload identity federation',
    icon: icon('app-registrations'),
    steps: [3],
    summary:
      'Lets the pipeline sign in with a token from its own provider. There is no secret to steal, to renew or to forget.',
    settings: [
      'An app registration that trusts one repository and one environment, written out in full. A wildcard is refused.',
      'It has no password and no certificate.',
      'It may deploy to the one application here. It cannot open the vault or the logs.',
      'The example trusts GitHub Actions. For Azure DevOps, change the issuer and the subject.',
    ],
    docs: {
      label: 'Workload identity federation',
      url: `${LEARN}/entra/workload-id/workload-identity-federation`,
    },
  },
  {
    id: 'app-service',
    name: 'Azure App Service',
    icon: icon('app-services'),
    steps: [3],
    summary:
      'Stands in for your own application. It has an identity of its own from Azure, and that is all it needs to read its secret.',
    settings: [
      'One small Linux server on the Basic plan. It is an example, not a size to run a business on.',
      'Its settings hold a pointer to the secret in Key Vault, never the secret.',
      'HTTPS only, and deploying with a user name and password is switched off.',
      'It goes out through a subnet, so the vault can let in that subnet and nothing else.',
    ],
    docs: {
      label: 'Managed identities for App Service',
      url: `${LEARN}/azure/app-service/overview-managed-identity`,
    },
  },
  {
    id: 'key-vault',
    name: 'Azure Key Vault',
    icon: icon('key-vault'),
    steps: [3],
    summary:
      'Keeps the secrets that cannot be replaced by an identity, such as another company’s API key.',
    settings: [
      'Its firewall refuses every network but the application’s subnet.',
      'The application may read secrets and may not change them.',
      'Purge protection is on, so a deleted vault can be brought back.',
      'Every read is logged.',
    ],
    docs: {
      label: 'Key Vault network security',
      url: `${LEARN}/azure/key-vault/general/network-security`,
    },
  },
  {
    id: 'defender-for-cloud',
    name: 'Microsoft Defender for Cloud',
    icon: icon('azure-defender'),
    steps: [4],
    summary:
      'Checks how the subscription is set up, and raises an alert when somebody manages it in a suspicious way.',
    settings: [
      'The check of your settings is the free one that every subscription can have.',
      'The Resource Manager plan is on. It watches what is done through the portal, the command line and the API.',
      'Its alerts go to Microsoft Sentinel.',
      'No other paid plan is on. Servers, databases and storage have plans of their own.',
    ],
    docs: {
      label: 'Microsoft Defender for Resource Manager',
      url: `${LEARN}/azure/defender-for-cloud/defender-for-resource-manager-introduction`,
    },
  },
  {
    id: 'log-analytics',
    name: 'Azure Monitor & Log Analytics',
    icon: icon('log-analytics'),
    steps: [5],
    summary:
      'Keeps the record: who signed in, what changed in the tenant, and who asked for which role and got it.',
    settings: [
      'Sign-ins by people, by applications on their behalf, by the pipeline and by managed identities.',
      'The audit log of the tenant, which has every role request and every approval in it.',
      'Kept for 90 days, which is included in the price of Sentinel.',
      'In a resource group of its own. The pipeline has no rights there.',
    ],
    docs: {
      label: 'Send Microsoft Entra logs to Azure Monitor',
      url: `${LEARN}/entra/identity/monitoring-health/howto-integrate-activity-logs-with-azure-monitor-logs`,
    },
  },
  {
    id: 'sentinel',
    name: 'Microsoft Sentinel',
    icon: icon('azure-sentinel'),
    steps: [4, 5],
    summary:
      'Puts Defender’s alerts next to the sign-in logs, so you can see who was behind an alert and how they got in.',
    settings: [
      'Switched on for the log workspace, with Defender for Cloud connected.',
      'No detection rule is set up here. Pick the ones you need from its content hub.',
      'Alerts from Defender for Cloud are free to bring in. The sign-in logs are not.',
      'Open it in the Microsoft Defender portal. The Azure portal stops showing it after March 31, 2027.',
    ],
    docs: {
      label: 'Microsoft Sentinel in the Defender portal',
      url: `${LEARN}/azure/sentinel/microsoft-sentinel-defender-portal`,
    },
  },
];

const waf = azureAssessment('2026-12-28', [
  reliability(
    'RE:01',
    'reliability/simplify',
    'Keep the design simple',
    'met',
    'Three policies, three groups of people and one place for the logs. Microsoft runs all of it but the example application.'
  ),
  reliability(
    'RE:05',
    'reliability/redundancy',
    'Add redundancy',
    'partly',
    'There are two emergency accounts and at least two approvers. The example application runs on one server.'
  ),
  reliability(
    'RE:07',
    'reliability/self-preservation',
    'Heal by itself',
    'partly',
    'In an outage Microsoft Entra keeps open sessions going from what it knew at their start. New sign-ins have to wait.'
  ),
  reliability(
    'RE:09',
    'reliability/disaster-recovery',
    'Plan for losing access',
    'partly',
    'The emergency accounts are the way back in when a policy locks everybody out. Trying them every 90 days is yours to plan.'
  ),
  reliability(
    'RE:10',
    'reliability/monitoring',
    'Watch its health',
    'partly',
    'Every sign-in is on record. Nothing warns you when the logs stop arriving, and then the emergency alert is silent too.'
  ),
  security(
    'SE:01',
    'security/establish-baseline',
    'Set a security baseline',
    'partly',
    'Defender for Cloud compares the subscription with Microsoft’s benchmark. Nobody is named to work through the list.'
  ),
  security(
    'SE:04',
    'security/segmentation',
    'Separate the parts',
    'met',
    'Those who ask and those who approve are different people, the logs are apart from the workload, and the pipeline reaches one application.'
  ),
  security(
    'SE:05',
    'security/identity-access',
    'Limit who can do what',
    'partly',
    'Access is conditional, timed and on record. The approval of two roles is set by hand, and a role given outside PIM is not blocked.'
  ),
  security(
    'SE:06',
    'security/networking',
    'Control traffic both ways',
    'partly',
    'The vault answers one subnet. The example application is open to the internet, and what it sends out is not filtered.'
  ),
  security(
    'SE:07',
    'security/encryption',
    'Encrypt data',
    'met',
    'HTTPS only, with TLS 1.2 or newer. Azure encrypts the vault and the logs at rest.'
  ),
  security(
    'SE:08',
    'security/harden-resources',
    'Harden every part',
    'partly',
    'No FTP, no deployment passwords and no shared key for the logs. The application and the vault still have public addresses.'
  ),
  security(
    'SE:09',
    'security/application-secrets',
    'Protect secrets',
    'partly',
    'The pipeline and the application keep none. Changing the ones left in the vault on a schedule is not set up.'
  ),
  security(
    'SE:10',
    'security/monitor-threats',
    'Detect threats',
    'partly',
    'An emergency sign-in sends an email, and Defender’s alerts sit beside the sign-in logs. No rule compares the two yet.'
  ),
  cost(
    'CO:02',
    'cost-optimization/cost-model',
    'Keep a cost model',
    'met',
    'Every line of the monthly cost is on this page, with its price and the day it was read.'
  ),
  cost(
    'CO:04',
    'cost-optimization/set-spending-guardrails',
    'Set spending guardrails',
    'partly',
    'A budget emails you about the Azure part. The licenses, most of the cost, are billed elsewhere and are not watched.'
  ),
  cost(
    'CO:05',
    'cost-optimization/get-best-rates',
    'Get the best rates',
    'open',
    'Prices here are list prices. Check first whether your Microsoft 365 plan already has these licenses in it.'
  ),
  cost(
    'CO:06',
    'cost-optimization/align-usage-to-billing-increments',
    'Pay only for what you use',
    'partly',
    'Everyone needs the dearer license because the risk of every sign-in is checked. Fewer people in that policy means fewer licenses.'
  ),
  cost(
    'CO:10',
    'cost-optimization/optimize-data-costs',
    'Spend less on data',
    'partly',
    'Logs are kept only as long as Sentinel’s price covers. All of them go to its dearest tier, the background sign-ins included.'
  ),
  cost(
    'CO:14',
    'cost-optimization/consolidation',
    'Share what can be shared',
    'met',
    'One workspace serves the alert, Sentinel and the audit trail, so nothing is collected twice.'
  ),
  operations(
    'OE:05',
    'operational-excellence/infrastructure-as-code-design',
    'Build it from code',
    'partly',
    'The policies, groups, Azure roles and logs are in one Terraform file. The emergency accounts and two role settings are made by hand.'
  ),
  operations(
    'OE:06',
    'operational-excellence/workload-supply-chain',
    'Deploy through a pipeline',
    'partly',
    'The pipeline signs in without a secret, from one environment. What it tests before it deploys is up to you.'
  ),
  operations(
    'OE:07',
    'operational-excellence/observability',
    'Monitor the whole of it',
    'partly',
    'Sign-ins, role requests and vault reads are collected. The subscription’s activity log and the application’s own traces are not.'
  ),
  operations(
    'OE:10',
    'operational-excellence/enable-automation',
    'Automate the routine',
    'partly',
    'Roles end by themselves. Renewing who may ask, and finding old permanent roles, is done by a person.'
  ),
  operations(
    'OE:11',
    'operational-excellence/safe-deployments',
    'Release in small steps',
    'partly',
    'Policies report before they block. Then all three start for everyone at once: there is no pilot group.'
  ),
  performance(
    'PE:03',
    'performance-efficiency/select-services',
    'Pick the right services',
    'met',
    'Sign-in, approval and detection are ready-made services of Microsoft’s, with no size for you to choose.'
  ),
  performance(
    'PE:04',
    'performance-efficiency/monitoring',
    'Measure performance',
    'open',
    'Nothing measures how long an operator waits for an approval, which is the delay people will feel.'
  ),
  performance(
    'PE:05',
    'performance-efficiency/scale-partition',
    'Scale well',
    'partly',
    'More people need more licenses and nothing else. The example application has one server and does not grow.'
  ),
  performance(
    'PE:07',
    'performance-efficiency/optimize-code-infrastructure',
    'Hand work to the platform',
    'met',
    'The application asks Azure for its token and its secret. It has no sign-in code of its own to keep safe.'
  ),
]);

const deploymentSteps = [
  'Make the two emergency accounts by hand. Use the onmicrosoft.com domain, make each a permanent Global Administrator, and register a passkey for each. Keep the two keys in different safes.',
  'Check your licenses. Everyone who signs in needs Microsoft Entra ID P2 here. The device policy also needs Microsoft Intune, unless your devices are joined to your own Active Directory.',
  'Save the file as main.tf and fill in its variables. Leave conditional_access_state as it is, so nobody is blocked yet.',
  'Run terraform apply as an Owner of the subscription who is also a Global Administrator for this one task.',
  'Sign in once with each emergency account and check that the email arrives. Do not go on until both work.',
  'In Privileged Identity Management, open the settings of the two Microsoft Entra roles in the file. Ask for approval by the approvers group, a reason, and four hours at most.',
  'Ask for a role as an operator, and see that an approver can say yes. Then list the permanent roles people still hold, in Microsoft Entra and in Azure, and remove all but those of the emergency accounts.',
  'Put your own address in admin_ip_rules and apply. Give yourself the Key Vault Secrets Officer role, add a secret named example-secret, then empty admin_ip_rules and apply again.',
  'Give the pipeline the client ID and tenant ID from the outputs, and your subscription ID. None of the three is a secret. Delete the old one it used.',
  'Help everyone register a passkey, a security key or Windows Hello for Business. For a week or two, read the Report-only tab in the sign-in logs and see who would have been stopped.',
  'When only the right people would be stopped, set conditional_access_state to enabled and apply. If security defaults are on in your tenant, turn them off then: these policies take their place.',
  'Open Microsoft Sentinel in the Defender portal and switch on the detection rules for Microsoft Entra ID that fit you.',
];

const costAnalysis = {
  region: 'East US 2',
  checkedOn: '2026-12-28',
  source: AZURE_PRICES,
  lines: [
    costLine(
      'Microsoft Entra ID P2, for 50 people',
      50,
      'people',
      10,
      'Paid yearly. From Microsoft’s own page, microsoft.com/en-us/security/microsoft-entra-pricing.'
    ),
    costLine(
      'Microsoft Sentinel, with Log Analytics in the price',
      5,
      'GB',
      4.76,
      '90 days of keeping are included.'
    ),
    costLine('Defender for Resource Manager, one subscription', HOURS, 'hours', 0.0069),
    costLine('Example application, App Service B1 on Linux', HOURS, 'hours', 0.017),
    costLine('Alert on the emergency accounts, every 5 minutes', 1, 'rule', 1.5),
  ],
  assumptions: [
    'An example company of 50 people who sign in, one subscription and 5 GB of logs a month. The number of people decides the cost.',
    'Sign-in logs are hard to predict. Microsoft counts about 11.5 KB for a sign-in, and background sign-ins can take 5 to 10 times the space of the others. Measure yours for two days.',
    'Not counted: Microsoft Intune for the device policy. Plan 1 is $8.00 for each person a month if you do not have it yet.',
    'Under a dollar, so not listed: Key Vault.',
    'List prices in US dollars, before tax and before any discount you have.',
  ],
  optimizations: [
    'Look at your Microsoft 365 plan first. E5 already has Microsoft Entra ID P2 in it.',
    'Keep the risk policy and the privileged roles to the people who need them. The others then need only P1, at $7.00.',
    'Move the background sign-ins to Sentinel’s data lake tier once no detection rule reads them.',
    'Delete the example application when your own is in its place. It is about $12 of the total.',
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
