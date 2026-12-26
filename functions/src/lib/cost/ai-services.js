/**
 * cost/ai-services.js — every AI service the Cost page shows, in the order it
 * shows them, and which row of the owner's subscriptions ledger belongs to
 * which one. Pure: it imports nothing, so ai.js, services.js and
 * first-entries.js can all read the one list.
 *
 * WHICH ROW BELONGS TO WHICH CARD. The owner types the vendor and the name as
 * they like ("ElevenLabs Creator", "Perplexity Pro", "Plaud Embedded"), so a
 * row is matched on whole words found in its vendor or its name, ignoring
 * capitals and punctuation. A row that this site added itself also carries a
 * fixed id (`firstEntryId`), which still finds it after it is renamed.
 *
 * NEVER A GUESS. A card takes a row's facts only when exactly one row fits
 * (a cancelled row gives way to a current one). Two rows that fit, a row that
 * fits two cards, or a row that only might be the one (`mayBe`: "Anthropic"
 * with a name that says neither API nor plan) leave the card `unclear`, and
 * the page can ask the owner instead.
 *
 * Kinds of card:
 *   prepaid       credit bought ahead; the site estimates what is left
 *   credits       the vendor says how many credits are left
 *   azure-budget  billed by Azure, read from its scope
 *   subscription  only the owner's ledger knows what it costs
 *   budget        a monthly budget this site enforces itself
 *   ledger        only the site's own usage estimate
 *   free          bills nothing
 */

/** Words of a text, lower case, with one space between and around them. */
const wordsOf = (value) =>
  ` ${String(value ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()} `;

/** The row's vendor and name as words. The bar keeps a phrase from running from one into the other. */
const textOf = (row) => `${wordsOf(row?.vendor)}|${wordsOf(row?.name)}`;
const hasAny = (text, phrases) => phrases.some((phrase) => text.includes(` ${phrase} `));

/** Anthropic sells two things: prepaid API credit and the Claude plans. These words tell them apart. */
const CLAUDE_WORDS = ['claude', 'anthropic'];
const CLAUDE_API_WORDS = ['api', 'credit', 'credits', 'console', 'prepaid'];
const CLAUDE_PLAN_WORDS = ['subscription', 'plan', 'pro', 'max', 'ultra', 'team', 'code'];
const isClaude = (text) => hasAny(text, CLAUDE_WORDS);
const onlyAnthropic = (text) => text.replace(/[|\s]+/g, ' ').trim().split(' ').every((word) => word === 'anthropic');

const isClaudeApi = (text) =>
  isClaude(text) &&
  (onlyAnthropic(text) || (hasAny(text, CLAUDE_API_WORDS) && !hasAny(text, CLAUDE_PLAN_WORDS)));
const isClaudePlan = (text) =>
  isClaude(text) &&
  !hasAny(text, CLAUDE_API_WORDS) &&
  (hasAny(text, ['claude']) || hasAny(text, CLAUDE_PLAN_WORDS));

const named = (...phrases) => (text) => hasAny(text, phrases);

const FIRST_ENTRY_NOTE = 'Added by the site. Fill in the plan, the price and the renewal date.';

/**
 * The cards, in the page's order. `setting` is the key the site itself needs
 * (absent when it needs none). `firstEntry` is the ledger row the site adds
 * once (first-entries.js). Its link is a billing page the vendor's own help
 * pages point to, or empty where that could not be checked (2026-12-26).
 */
export const AI_SERVICES = Object.freeze(
  [
    {
      id: 'anthropic',
      label: 'Claude (Anthropic API)',
      kind: 'prepaid',
      setting: 'ANTHROPIC_API_KEY',
      matches: isClaudeApi,
      mayBe: isClaude,
    },
    {
      id: 'elevenlabs',
      label: 'ElevenLabs',
      kind: 'credits',
      setting: 'ELEVENLABS_API_KEY',
      matches: named('elevenlabs', 'eleven labs'),
      firstEntry: { name: 'ElevenLabs', vendor: 'ElevenLabs', link: '' },
    },
    {
      id: 'foundry',
      label: 'Microsoft Foundry (Azure)',
      kind: 'azure-budget',
      scopeId: 'foundry',
      matches: named('foundry'),
    },
    {
      id: 'perplexity',
      label: 'Perplexity',
      kind: 'subscription',
      matches: named('perplexity'),
      firstEntry: { name: 'Perplexity', vendor: 'Perplexity', link: '' },
    },
    {
      id: 'claude-subscription',
      label: 'Claude subscription',
      kind: 'subscription',
      matches: isClaudePlan,
      mayBe: isClaude,
      firstEntry: { name: 'Claude subscription', vendor: 'Claude', link: 'https://claude.ai/settings/billing' },
    },
    {
      id: 'github-copilot',
      label: 'GitHub Copilot',
      kind: 'subscription',
      matches: (text) => hasAny(text, ['copilot']) && hasAny(text, ['github']),
      // "Copilot" alone may be this one; Microsoft's own Copilot is not.
      mayBe: (text) => hasAny(text, ['copilot']) && !hasAny(text, ['microsoft', '365', 'm365']),
      firstEntry: { name: 'GitHub Copilot', vendor: 'GitHub Copilot', link: 'https://github.com/settings/billing' },
    },
    {
      id: 'plaud',
      label: 'Plaud',
      kind: 'subscription',
      setting: 'PLAUD_EMBEDDED_API_KEY',
      matches: named('plaud'),
      firstEntry: { name: 'Plaud', vendor: 'Plaud', link: '' },
    },
    {
      id: 'replicate',
      label: 'Replicate (images)',
      kind: 'budget',
      setting: 'REPLICATE_API_KEY',
      matches: named('replicate'),
    },
    {
      id: 'firecrawl',
      label: 'Firecrawl',
      kind: 'subscription',
      setting: 'FIRECRAWL_API_KEY',
      matches: named('firecrawl'),
      firstEntry: { name: 'Firecrawl', vendor: 'Firecrawl', link: '' },
    },
    {
      id: 'openai',
      label: 'OpenAI',
      kind: 'ledger',
      setting: 'OPENAI_API_KEY',
      matches: named('openai', 'open ai', 'chatgpt'),
    },
    { id: 'nvidia', label: 'NVIDIA API', kind: 'free', setting: 'NVIDIA_API_KEY', matches: named('nvidia') },
    // Last: still in use until it is removed in a later change.
    { id: 'gemini', label: 'Google Gemini', kind: 'ledger', setting: 'GEMINI_API_KEY', matches: named('gemini') },
  ].map((service) =>
    Object.freeze({
      ...service,
      ...(service.firstEntry
        ? { firstEntry: Object.freeze({ category: 'ai', note: FIRST_ENTRY_NOTE, ...service.firstEntry }) }
        : {}),
    })
  )
);

/** The fixed id of the ledger row this site adds for a service. */
export const firstEntryId = (serviceId) => `first-entry-${serviceId}`;

/** The services a row fits by its words, or by its fixed id when its words do not settle it. */
function servicesOf(row) {
  const text = textOf(row);
  const byWords = AI_SERVICES.filter((service) => service.matches(text));
  if (byWords.length === 1) return byWords;
  const byId = AI_SERVICES.filter((service) => row?.id === firstEntryId(service.id));
  return byId.length > 0 ? byId : byWords;
}

/**
 * The ledger rows of each service: `rows` fit it and no other, `doubtful`
 * may be it. A row lands in one service's `rows` at most, so adding them up
 * counts nothing twice.
 *
 * @param {object[]} items ledger rows (stored or presented)
 * @returns {Map<string, { rows: object[], doubtful: object[] }>}
 */
export function assignLedgerRows(items) {
  const out = new Map(AI_SERVICES.map((service) => [service.id, { rows: [], doubtful: [] }]));
  for (const row of items || []) {
    const fits = servicesOf(row);
    if (fits.length === 1) {
      out.get(fits[0].id).rows.push(row);
      continue;
    }
    const text = textOf(row);
    const maybe = fits.length > 1 ? fits : AI_SERVICES.filter((service) => service.mayBe?.(text));
    for (const service of maybe) out.get(service.id).doubtful.push(row);
  }
  return out;
}

/** Whether any of `items` is, or may be, the service a `{ vendor, name }` suggestion names. */
export function hasRowForSuggestion(items, suggestion) {
  const fits = servicesOf(suggestion);
  if (fits.length !== 1) return false;
  const { rows, doubtful } = assignLedgerRows(items).get(fits[0].id);
  return rows.length + doubtful.length > 0;
}
