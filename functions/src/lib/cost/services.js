/**
 * cost/services.js — the ledger of subscriptions the platform pays for
 * outside Azure (ADR 0039): what one row looks like, how a request is checked
 * into one, and the figures the page adds up from them.
 *
 * Cloudflare, the domain host, Publer, Resend, GitHub, Docker Hub and the rest
 * bill on their own accounts, where no Azure budget and no API of ours can see
 * them (docs/architecture/cost-analysis.md lists them as "tracked
 * separately"). So this is a sheet the owner keeps by hand, the way the
 * reminders sheet is, and the page turns it into a monthly figure, a list of
 * renewals coming up, calendar items and alerts.
 *
 * Stored row (one entry of the ledger document's `items` list):
 *
 *   id             UUID
 *   name           required, up to MAX_NAME_LENGTH, one line
 *   vendor         up to MAX_VENDOR_LENGTH, may be empty
 *   category       one of CATEGORIES
 *   plan           up to MAX_PLAN_LENGTH
 *   amount         the price per cycle, >= 0, or null when not yet known
 *   currency       three letters, USD unless said
 *   cycle          one of model.js CYCLES
 *   nextRenewal    a real UTC day as YYYY-MM-DD, or null
 *   autoRenew      boolean
 *   status         active | trial | cancelled
 *   paymentMethod  up to MAX_PAYMENT_LENGTH; the form says "never a card number"
 *   link           '' or an https URL or an admin route
 *   note           up to MAX_NOTE_LENGTH
 *   createdAt, updatedAt
 *
 * presentItem names the fields it returns and adds the two computed ones
 * (monthlyEquivalent, daysUntilRenewal), so a field added to the stored row
 * later is withheld until someone lists it here. Nothing here is logged: a
 * failure is logged by its code, an audit row carries the id and the names
 * of changed fields.
 */
import { AuthoredError } from '../http/error-response.js';
import { SECRET_CATALOG } from '../secret-catalog.js';
import { AI_SERVICES, hasRowForSuggestion } from './ai-services.js';
import { CYCLES, daysUntil, money, monthlyEquivalent } from './model.js';
import {
  CostServiceValidationError,
  MAX_NAME_LENGTH,
  MAX_PLAN_LENGTH,
  MAX_VENDOR_LENGTH,
  normalizeAmount,
  normalizeBoolean,
  normalizeCurrency,
  normalizeLink,
  normalizeNote,
  normalizePayment,
  normalizeRenewal,
  oneLine,
  oneOf,
} from './service-fields.js';

export {
  CostServiceValidationError,
  MAX_AMOUNT,
  MAX_LINK_LENGTH,
  MAX_NAME_LENGTH,
  MAX_NOTE_LENGTH,
  MAX_PAYMENT_LENGTH,
  MAX_PLAN_LENGTH,
  MAX_VENDOR_LENGTH,
} from './service-fields.js';

export const MAX_ITEMS = 200;
/** Renewals this many days out are "coming up" on the page and the calendar. */
export const UPCOMING_DAYS = 30;

export const CATEGORIES = Object.freeze([
  { id: 'infrastructure', label: 'Infrastructure' },
  { id: 'ai', label: 'AI' },
  { id: 'communication', label: 'Communication' },
  { id: 'content', label: 'Content' },
  { id: 'developer', label: 'Developer tools' },
  { id: 'other', label: 'Other' },
]);
export const CATEGORY_IDS = Object.freeze(CATEGORIES.map((c) => c.id));
export const STATUSES = Object.freeze(['active', 'trial', 'cancelled']);

const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

export class CostServiceNotFoundError extends AuthoredError {
  constructor() {
    super('That subscription no longer exists. Reload the page to see the current list.', {
      code: 'SERVICE_NOT_FOUND',
      status: 404,
    });
  }
}

export class CostLedgerFullError extends AuthoredError {
  constructor() {
    super(`The ledger holds ${MAX_ITEMS} subscriptions already. Remove one before adding another.`, {
      code: 'LEDGER_FULL',
      status: 400,
    });
  }
}

const fail = (message) => {
  throw new CostServiceValidationError(message);
};

const isPlainObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

export const isItemId = (id) => typeof id === 'string' && ID_PATTERN.test(id);

export const EDITABLE_FIELDS = Object.freeze([
  'name',
  'vendor',
  'category',
  'plan',
  'amount',
  'currency',
  'cycle',
  'nextRenewal',
  'autoRenew',
  'status',
  'paymentMethod',
  'link',
  'note',
]);

function assertOnlyKeys(body, where) {
  const unknown = Object.keys(body).filter((key) => !EDITABLE_FIELDS.includes(key));
  if (unknown.length > 0) {
    fail(`Unknown field(s) in ${where}: ${unknown.join(', ')}. Allowed: ${EDITABLE_FIELDS.join(', ')}`);
  }
}

/**
 * The fields of one subscription, checked, with `current` supplying anything
 * the body leaves out (a create passes none). Every editable field comes back.
 */
export function normalizeFields(body, current = null) {
  if (!isPlainObject(body)) fail('The body must be a JSON object');
  assertOnlyKeys(body, 'the body');
  const pick = (key) => (key in body ? body[key] : current?.[key]);
  return {
    name: oneLine(pick('name'), 'name', MAX_NAME_LENGTH, { required: true }),
    vendor: oneLine(pick('vendor'), 'vendor', MAX_VENDOR_LENGTH),
    category: oneOf(pick('category'), 'category', CATEGORY_IDS, 'other'),
    plan: oneLine(pick('plan'), 'plan', MAX_PLAN_LENGTH),
    amount: normalizeAmount(pick('amount')),
    currency: normalizeCurrency(pick('currency')),
    cycle: oneOf(pick('cycle'), 'cycle', CYCLES, 'monthly'),
    nextRenewal: normalizeRenewal(pick('nextRenewal')),
    autoRenew: normalizeBoolean(pick('autoRenew'), 'autoRenew', true),
    status: oneOf(pick('status'), 'status', STATUSES, 'active'),
    paymentMethod: normalizePayment(pick('paymentMethod')),
    link: normalizeLink(pick('link')),
    note: normalizeNote(pick('note')),
  };
}

/** A PATCH body: at least one editable field, no other key. Returns the names it carries. */
export function patchFields(body) {
  if (!isPlainObject(body)) fail('The body must be a JSON object');
  assertOnlyKeys(body, 'the body');
  const names = Object.keys(body);
  if (names.length === 0) fail('Nothing to change: send at least one field');
  return names;
}

export function newItem(fields, { id, at }) {
  return { id, ...fields, createdAt: at, updatedAt: at };
}

/** A stored row this code can show: an id and a name, at least. */
export function isStoredItem(row) {
  return isPlainObject(row) && isItemId(row.id) && typeof row.name === 'string' && row.name.trim() !== '';
}

/**
 * One row as the page reads it: the stored fields, each run through the same
 * check the form uses (a row edited by hand cannot send on what the form would
 * refuse; a bad value becomes the empty default), plus the two computed ones.
 */
export function presentItem(row, today) {
  let fields;
  try {
    fields = normalizeFields({}, row);
  } catch {
    fields = normalizeFields({ name: String(row.name).trim().slice(0, MAX_NAME_LENGTH) || 'Unnamed' });
  }
  return {
    id: row.id,
    ...fields,
    createdAt: typeof row.createdAt === 'string' ? row.createdAt : null,
    updatedAt: typeof row.updatedAt === 'string' ? row.updatedAt : null,
    monthlyEquivalent: monthlyEquivalent(fields.amount, fields.cycle),
    daysUntilRenewal: fields.nextRenewal ? daysUntil(fields.nextRenewal, today) : null,
  };
}

/** By name, then id. */
export const compareItems = (a, b) =>
  String(a.name).localeCompare(String(b.name), 'en', { sensitivity: 'base' }) ||
  String(a.id).localeCompare(String(b.id));

/** Active and trial rows: the ones that bill. */
const bills = (item) => item.status !== 'cancelled';

/**
 * What the page adds up from the presented rows.
 *
 * @param {object[]} items presented rows
 * @returns {{ count: number, monthlyEquivalent: number, annualEquivalent: number, byCategory: object[], upcoming: object[], overdue: object[], items: object[] }}
 */
export function summarizeServices(items, { upcomingDays = UPCOMING_DAYS } = {}) {
  const sorted = items.slice().sort(compareItems);
  const billing = sorted.filter(bills);
  const monthly = money(billing.reduce((sum, item) => sum + item.monthlyEquivalent, 0));
  const byCategory = CATEGORIES.map((category) => {
    const rows = billing.filter((item) => item.category === category.id);
    return {
      category: category.id,
      label: category.label,
      count: rows.length,
      monthlyEquivalent: money(rows.reduce((sum, item) => sum + item.monthlyEquivalent, 0)),
    };
  }).filter((row) => row.count > 0);
  const dated = billing.filter((item) => Number.isFinite(item.daysUntilRenewal));
  const bySoonest = (a, b) => a.daysUntilRenewal - b.daysUntilRenewal || compareItems(a, b);
  return {
    count: sorted.length,
    monthlyEquivalent: monthly,
    annualEquivalent: money(monthly * 12),
    byCategory,
    upcoming: dated
      .filter((item) => item.daysUntilRenewal >= 0 && item.daysUntilRenewal <= upcomingDays)
      .sort(bySoonest),
    overdue: dated.filter((item) => item.daysUntilRenewal < 0).sort(bySoonest),
    items: sorted,
  };
}

/**
 * Vendors the site is configured with (the API-keys catalogue, and the
 * subscriptions above that hold no key there) that the ledger does not list
 * yet, as one-click suggestions. Vendor is the word
 * before any dash or em dash in the catalogue label ("Publer — API key" is
 * Publer), matched case-insensitively against the ledger's vendor and name.
 */
/**
 * Subscriptions the estate pays for that hold no key in the catalogue, so the
 * catalogue alone would never suggest them (2026-11-22): Perplexity, the Claude
 * subscription the `@claude` workflow runs on, GitHub Copilot, whose code
 * review reads every pull request, Hostinger, which rents out the lab
 * host, and Cloudflare, the zone's host (#1905; its keys are in the Site
 * platform section, which is not suggested by itself). Each has a card on
 * Integrations → Services that points here for its plan and price.
 */
export const SUGGESTED_SUBSCRIPTIONS = Object.freeze(
  [
    // The AI subscriptions, from the one list that also adds their first row.
    ...AI_SERVICES.filter((service) => service.firstEntry && !service.setting).map(
      ({ firstEntry: { name, vendor, category, link } }) => ({ name, vendor, category, link })
    ),
    { name: 'Hostinger (lab host)', vendor: 'Hostinger', category: 'infrastructure', link: '' },
    // Cloudflare's keys are all in the Site platform section, which is not
    // suggested by itself, so the vendor whose card links here (#1905) is
    // named here: its plan (Free today) is the owner's to record.
    { name: 'Cloudflare', vendor: 'Cloudflare', category: 'infrastructure', link: '' },
    // Tailscale's OAuth client is in the Hybrid Lab section, which is not
    // suggested by itself, so the vendor whose card links here (#2140) is
    // named here: its plan is the owner's to record.
    { name: 'Tailscale', vendor: 'Tailscale', category: 'infrastructure', link: '' },
  ].map(Object.freeze)
);

/** The ledger category a catalogue section's vendor is suggested under; any other section is "other". */
const SECTION_CATEGORIES = new Map([
  ['gen-ai', 'ai'],
  ['ai-services', 'ai'],
  ['communication', 'communication'],
  ['content', 'content'],
  ['code-quality', 'developer'],
]);

export const SUGGESTED_VENDORS = Object.freeze(
  [
    ...SUGGESTED_SUBSCRIPTIONS,
    ...new Map(
      SECRET_CATALOG.filter((entry) => !['cloud', 'platform', 'labs'].includes(entry.section)).map(
        (entry) => {
          const vendor = entry.label.split(/\s[—-]\s/)[0].trim();
          const category = SECTION_CATEGORIES.get(entry.section) ?? 'other';
          return [vendor.toLowerCase(), { name: vendor, vendor, category, link: '' }];
        }
      )
    ).values(),
  ].sort((a, b) => a.name.localeCompare(b.name))
);

export function suggestionsFor(items) {
  const known = new Set(
    items.flatMap((item) => [String(item.vendor || '').toLowerCase(), String(item.name || '').toLowerCase()])
  );
  // The second check knows "Plaud" and "Plaud Embedded" are one service.
  return SUGGESTED_VENDORS.filter((s) => !known.has(s.vendor.toLowerCase()) && !hasRowForSuggestion(items, s));
}
