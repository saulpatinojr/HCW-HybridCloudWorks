/**
 * keysModel.js — what the Keys tab knows about each key beyond its light:
 * the type, vendor and service it is filtered by, where it is used, and when
 * it was last checked. Pure, so the filters can be tested without a page.
 *
 * No value is here, and none can be: every field is a name, a date or a
 * sentence.
 */
import { SERVICE_GROUPS, SERVICES } from './serviceRegistry';
import { AGENT_VAULT_REFERENCES } from './agentVaultReferences';
import { buildKeyGroups } from './integrationView';
import { persistedVerdict } from './integrationStatus';
import { presentationOf } from './StateDot';

/** What kind of value a key is, read from the ending of its name. First match wins. */
const TYPES = [
  [/-(CLIENT|ACCESS-KEY|WORKSPACE|CHAT)-ID$/, 'ID'],
  [/-URL$/, 'Address'],
  [/(TOKEN|TOKEN-2|-token)$/, 'Token'],
  [/(SECRET|SECRET-KEY|SECRET-ACCESS-KEY|SALT|_secret)$/, 'Secret'],
  [/(KEY|_key)$/, 'API key'],
];

export function typeOf(name) {
  return TYPES.find(([pattern]) => pattern.test(name))?.[1] ?? 'Other';
}

const OWN = 'Hybrid Cloud Works';

/**
 * The company behind a key, where that is not simply the service's own name.
 * By the start of the key's name, because one card can hold two vendors (the
 * pricing card has Amazon's keys and Google's).
 */
const VENDORS = [
  ['GEMINI-', 'Google'],
  ['YOUTUBE-', 'Google'],
  ['GCP-', 'Google'],
  ['AWS-', 'Amazon Web Services'],
  ['AZURE-', 'Microsoft'],
  ['NVIDIA-', 'NVIDIA'],
  ['STREAMYARD-', 'StreamYard'],
  ['CLOUDFLARE-', 'Cloudflare'],
  ['TURNSTILE-', 'Cloudflare'],
  ['CF-', 'Cloudflare'],
  ['CODER-', 'Coder'],
  ['CLIENT-IP-SALT', OWN],
  ['PREVIEW-', OWN],
  ['SPEAKING-', OWN],
  ['AGENT-NOTES-', OWN],
];

/**
 * Where each service is called and how the site signs in, for a key's
 * details. From the server's own clients (functions/src/lib), in words.
 */
const CONNECTIONS = {
  publer: ['app.publer.com/api/v1', 'API key in a header, with the workspace ID beside it'],
  resend: ['api.resend.com', 'API key in a header (Bearer)'],
  linkie: ['app.linkie.bio/api/v1', 'API key in a header (Bearer)'],
  telegram: ['api.telegram.org', 'Bot token in the address'],
  'speaking-email-intake': ['This site’s own mail intake', 'Shared secret the sender must show'],
  podbean: ['api.podbean.com/v1', 'Client ID and secret, exchanged for a short-lived token'],
  streamyard: ['This site’s own webhook', 'Shared key StreamYard sends with each call'],
  youtube: ['www.googleapis.com/youtube/v3', 'API key in the address'],
  plaud: ['platform-us.plaud.ai/developer/api', 'Client ID and API key in headers'],
  bee: ['api.developer.bee.amazon.dev', 'Token in a header (Bearer)'],
  'community-days': ['api.communitydays.org/v1', 'API key in a header (Bearer)'],
  gemini: ['generativelanguage.googleapis.com', 'API key in a header'],
  anthropic: ['api.anthropic.com/v1', 'API key in a header'],
  openai: ['api.openai.com/v1', 'API key in a header (Bearer)'],
  nvidia: ['integrate.api.nvidia.com/v1', 'API key in a header (Bearer)'],
  elevenlabs: ['api.elevenlabs.io/v1', 'API key in a header'],
  'azure-speech': ['Azure AI Speech, in the site’s region', 'Resource key in a header'],
  firecrawl: ['api.firecrawl.dev/v2', 'API key in a header (Bearer)'],
  replicate: ['api.replicate.com/v1', 'Token in a header (Bearer)'],
  qlty: ['api.qlty.sh', 'Token in a header (Bearer)'],
  aikido: [
    'Aikido’s API, in the account’s region',
    'Client ID and secret, exchanged for a one-hour token',
  ],
  cloudflare: ['api.cloudflare.com/client/v4', 'Token in a header (Bearer)'],
  'hybrid-lab': ['The Coder address stored here', 'Token in a header'],
  tailscale: ['api.tailscale.com/api/v2', 'Client ID and secret, exchanged for a one-hour token'],
  'agent-notes': ['agent-notes.lab.hybridcloudworks.com', 'Key in a header (Bearer)'],
};

/** Keys whose own use differs from their card's usual one. */
const CONNECTIONS_BY_KEY = {
  'AWS-ACCESS-KEY-ID': [
    'Amazon’s price list API',
    'Access key ID and secret, used to sign each request',
  ],
  'AWS-SECRET-ACCESS-KEY': [
    'Amazon’s price list API',
    'Access key ID and secret, used to sign each request',
  ],
  'GCP-BILLING-API-KEY': ['cloudbilling.googleapis.com/v1', 'API key in the address'],
  'CODER-BROKER-TOKEN': ['The Coder address stored here', 'Token in a header'],
  'CODER-BROKER-TOKEN-2': ['The Coder address stored here', 'Token in a header'],
  'CF-ORIGIN-SECRET': ['Every request Cloudflare passes to this site', 'Shared secret in a header'],
  'TURNSTILE-SECRET-KEY': [
    'challenges.cloudflare.com/turnstile/v0/siteverify',
    'Secret sent with each visitor’s check',
  ],
};

/** The four lights as filters, in the order they are drawn, then what this site only lists. */
export const STATUS_FILTERS = Object.freeze(
  ['live', 'pending', 'failing', 'never', 'elsewhere'].map((value) => ({
    value,
    label: presentationOf(value).label,
  }))
);

export const EMPTY_FILTERS = Object.freeze({
  type: Object.freeze([]),
  vendor: Object.freeze([]),
  service: Object.freeze([]),
  status: Object.freeze([]),
});

const describe = (row, service) => {
  const connection = CONNECTIONS_BY_KEY[row.secret] ?? CONNECTIONS[service?.id] ?? null;
  const serviceName = service?.name ?? 'This site';
  return {
    ...row,
    type: row.type ?? typeOf(row.secret),
    vendor:
      row.vendor ?? VENDORS.find(([start]) => row.secret.startsWith(start))?.[1] ?? serviceName,
    service: serviceName,
    serviceId: service?.id ?? null,
    status: row.state,
    endpoint: connection?.[0] ?? null,
    authentication: connection?.[1] ?? null,
    providerUrl: service?.url ?? null,
    reach: service?.securityNote ?? null,
  };
};

/**
 * The tab's groups, each row carrying what the filters and the details need.
 * The Agent Vault's lab-host keys join their group as references: rows this
 * site lists and does not hold.
 */
export function buildKeyRows({ sections = [], secrets = [] } = {}) {
  const { groups, otherSections } = buildKeyGroups({ sections, secrets });
  const serviceOf = (name) => SERVICES.find((service) => service.secrets?.includes(name));
  const agentVault = SERVICES.find((service) => service.id === 'agent-notes');
  const references = secrets.length
    ? AGENT_VAULT_REFERENCES.map((item) => describe({ ...item, state: 'elsewhere' }, agentVault))
    : [];
  const enrich = (group) => ({
    ...group,
    items: group.items.map((item) => describe(item, serviceOf(item.secret))),
  });

  const named = SERVICE_GROUPS.map((group) => {
    const found = groups.find((entry) => entry.id === group.id);
    const items = [
      ...(found ? enrich(found).items : []),
      ...(group.id === agentVault.group ? references : []),
    ];
    return { ...group, items };
  }).filter((group) => group.items.length > 0);
  return [...named, ...otherSections.map((section) => ({ ...enrich(section), other: true }))];
}

/** Within one filter any choice matches; across filters every one must. */
export function matches(row, filters, except = null) {
  return Object.entries(filters).every(
    ([name, chosen]) => name === except || chosen.length === 0 || chosen.includes(row[name])
  );
}

/**
 * One filter's choices with how many rows each would show given the OTHER
 * filters, so the numbers follow every click. A choice that is ticked stays
 * listed at zero, or it could not be unticked.
 */
export function filterOptions(rows, filters, name) {
  const counts = new Map();
  for (const row of rows) {
    if (!counts.has(row[name])) counts.set(row[name], 0);
    if (matches(row, filters, name)) counts.set(row[name], counts.get(row[name]) + 1);
  }
  if (name === 'status') {
    return STATUS_FILTERS.map((option) => ({ ...option, count: counts.get(option.value) ?? 0 }));
  }
  return [...counts]
    .map(([value, count]) => ({ value, label: value, count }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

export function toggled(filters, name, value) {
  const chosen = filters[name];
  return {
    ...filters,
    [name]: chosen.includes(value) ? chosen.filter((item) => item !== value) : [...chosen, value],
  };
}

export const isFiltering = (filters) => Object.values(filters).some((chosen) => chosen.length > 0);

/**
 * The newest check of a key, from whichever saw it last: the site using it,
 * an activation, or its service's Test. `{ ok, at, by }`, or null.
 */
export function lastValidation(row, statuses = {}) {
  const seen = [];
  if (row.lastOkAt) seen.push({ ok: true, at: row.lastOkAt, by: 'the site' });
  if (row.lastFailAt) seen.push({ ok: false, at: row.lastFailAt, by: 'the site' });
  for (const id of row.testedByIds ?? []) {
    const verdict = persistedVerdict(statuses[id]);
    if (verdict) {
      const service = SERVICES.find((entry) => entry.id === id);
      seen.push({ ok: verdict.ok, at: verdict.at, by: `the ${service?.name ?? id} test` });
    }
  }
  return seen.sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0] ?? null;
}
