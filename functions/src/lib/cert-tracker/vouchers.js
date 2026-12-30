/**
 * cert-tracker/vouchers.js: how a save's vouchers are checked (#2436, design
 * section 1). Split out of fields.js so each file stays small.
 *
 * THERE IS NO FIELD FOR A VOUCHER CODE (owner decision 3, 2026-12-28). A
 * voucher keeps only a pointer to where its code already is: the mailbox and
 * folder, or the vendor's portal. Its label, hint, folder, mailbox, portal and
 * portal link are refused when they hold text shaped like a code. A refusal
 * names the field and the rule, never the value sent.
 */
import { dayOf, fail, guardedText, listOf, missing, oneOf, onlyKnown, plainText, portalUrl } from './checks.js';
import { LIMITS, OBTAINED_VIA, SOURCE_KINDS, VOUCHER_STATUSES } from './lists.js';

// ── the source pointer ────────────────────────────────────────────────────

const SOURCE_FIELDS = Object.freeze(['kind', 'mailbox', 'folder', 'portal', 'portalUrl', 'hint']);

function sourceOf(value, label) {
  if (missing(value)) fail(`${label}: where to find it is required.`);
  onlyKnown(value, SOURCE_FIELDS, `${label} source`);
  const source = {
    kind: oneOf(value.kind, `${label} source kind`, SOURCE_KINDS),
    mailbox: plainText(value.mailbox, `${label} mailbox`, LIMITS.mailbox),
    folder: guardedText(value.folder, `${label} folder`, LIMITS.folder),
    portal: plainText(value.portal, `${label} portal`, LIMITS.portal),
    portalUrl: portalUrl(value.portalUrl),
    hint: guardedText(value.hint, `${label} hint`, LIMITS.hint),
  };
  if (source.kind === 'mailbox' && !source.mailbox && !source.folder) {
    fail(`${label}: name the mailbox or the folder it is filed in.`);
  }
  if (source.kind === 'vendor-portal' && !source.portal && !source.portalUrl) {
    fail(`${label}: name the vendor portal or give its sign-in page.`);
  }
  return source;
}

// ── vouchers ──────────────────────────────────────────────────────────────

const VOUCHER_FIELDS = Object.freeze([
  'id',
  'label',
  'obtainedVia',
  'source',
  'bookingDeadline',
  'expires',
  'portalCheckDate',
  'portalCheckedAt',
  'status',
]);

/** A voucher id this code made: `v_` and a UUID. */
export const VOUCHER_ID = /^v_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * The vouchers of a save. An entry with an id must be one already on the
 * record; an entry without one is new and gets an id made here. A voucher an
 * attempt names cannot be removed (mark it used instead).
 */
export function vouchersOf(value, { stored = [], attempts = [], uuid }) {
  const list = listOf(value, 'Vouchers', LIMITS.vouchers);
  const byId = new Map(stored.map((v) => [v.id, v]));
  const seen = new Set();
  const out = list.map((entry, i) => {
    const label = `Voucher ${i + 1}`;
    onlyKnown(entry, VOUCHER_FIELDS, label);
    let id;
    if (missing(entry.id)) {
      id = `v_${uuid()}`;
    } else {
      if (typeof entry.id !== 'string' || !byId.has(entry.id)) {
        fail(`${label} is not on this record any more. Reload the record and try again.`);
      }
      if (seen.has(entry.id)) fail(`${label} appears twice.`);
      id = entry.id;
    }
    seen.add(id);
    const voucher = {
      id,
      label: guardedText(entry.label, `${label} label`, LIMITS.voucherLabel),
      obtainedVia: oneOf(entry.obtainedVia, `${label} how it was obtained`, OBTAINED_VIA),
      source: sourceOf(entry.source, label),
      bookingDeadline: dayOf(entry.bookingDeadline, `${label} book-by day`),
      expires: dayOf(entry.expires, `${label} expiry`),
      portalCheckDate: dayOf(entry.portalCheckDate, `${label} portal check day`),
      // Kept from the stored voucher: only **Checked today** writes it.
      portalCheckedAt: byId.get(id)?.portalCheckedAt ?? null,
      status: oneOf(entry.status, `${label} status`, VOUCHER_STATUSES, { fallback: 'live' }),
    };
    if (voucher.bookingDeadline && voucher.expires && voucher.bookingDeadline > voucher.expires) {
      fail(`${label}: the book-by day must be on or before its expiry.`);
    }
    if (voucher.status === 'live' && !voucher.bookingDeadline && !voucher.expires && !voucher.portalCheckDate) {
      fail(`${label} has no book-by day and no expiry, so it needs a day to check the portal.`);
    }
    return voucher;
  });
  const kept = new Set(out.map((v) => v.id));
  for (const attempt of attempts) {
    if (attempt?.voucherId && byId.has(attempt.voucherId) && !kept.has(attempt.voucherId)) {
      fail('A voucher used on an exam attempt cannot be removed. Mark it used instead.');
    }
  }
  return out;
}
