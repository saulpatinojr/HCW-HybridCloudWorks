/**
 * The Cert Tracker Page's rules (#2436, T3; design:
 * docs/architecture/cert-tracker.md).
 *
 * The fixed lists below are the browser's copy of the server's
 * (functions/src/lib/cert-tracker/lists.js). They are held together by
 * functions/src/lib/cert-tracker/lists-mirror.test.js, which fails when the
 * two differ, so change the server's file first.
 *
 * It imports nothing, so that server test can read it. Everything here is pure: the lists, how a record becomes a form and a form
 * a save, the order of the Queue, the Portal checks and Vouchers views, and
 * how loud a deadline is. Every example in the tests is made up ("Example
 * Cloud Associate", EX-100, "Example Vendor").
 *
 * THERE IS NO FIELD FOR A VOUCHER CODE. A voucher holds only where its code
 * already is (a mailbox and folder, or a vendor portal). The server refuses
 * text shaped like a code, and the form says so beside the boxes.
 */

// ── routes ────────────────────────────────────────────────────────────────

export const TRACKER_ROUTE = 'cms/cert-tracker';
export const DEADLINES_ROUTE = `${TRACKER_ROUTE}/deadlines`;
const enc = encodeURIComponent;
export const recordRoute = (id) => `${TRACKER_ROUTE}/${enc(id)}`;
export const sparksRoute = (id) => `${recordRoute(id)}/sparks`;
export const sparkRoute = (id, sparkId) => `${sparksRoute(id)}/${enc(sparkId)}`;
export const portalCheckedRoute = (id, voucherId) =>
  `${recordRoute(id)}/vouchers/${enc(voucherId)}/checked`;

// ── the server's lists (mirrored, see the header) ─────────────────────────

/** The owner's own role: every route asks for it, reads included. */
export const TRACKER_MIN_ROLE = 'super_admin';

export const KINDS = Object.freeze(['earn', 'renewal']);

export const STATUSES = Object.freeze([
  'holding',
  'studying',
  'scheduled',
  'passed',
  'failed',
  'expired-unused',
]);

export const OPEN_STATUSES = Object.freeze(['holding', 'studying', 'scheduled', 'failed']);

export const START_STATUSES = Object.freeze(['holding', 'studying', 'scheduled']);

export const SAVE_TRANSITIONS = Object.freeze({
  holding: Object.freeze(['studying', 'scheduled', 'expired-unused']),
  studying: Object.freeze(['scheduled', 'expired-unused']),
  scheduled: Object.freeze(['studying']),
  passed: Object.freeze([]),
  failed: Object.freeze(['studying', 'scheduled', 'expired-unused']),
  'expired-unused': Object.freeze(['holding']),
});

export const OBTAINED_VIA = Object.freeze([
  'voucher',
  'portal-preapproval',
  'course-registration',
  'renewal-eligibility',
  'paid',
]);

export const SOURCE_KINDS = Object.freeze(['mailbox', 'vendor-portal', 'other']);

export const VOUCHER_STATUSES = Object.freeze(['live', 'used', 'expired']);

export const DEADLINE_KINDS = Object.freeze([
  Object.freeze({
    kind: 'bookingDeadline',
    label: 'Book by',
    keptOn: 'voucher',
    field: 'bookingDeadline',
    warnDays: 21,
    dated: true,
  }),
  Object.freeze({
    kind: 'eligibilityExpiry',
    label: 'Voucher expires',
    keptOn: 'voucher',
    field: 'expires',
    warnDays: 30,
    dated: true,
  }),
  Object.freeze({
    kind: 'courseAccessExpiry',
    label: 'Course access ends',
    keptOn: 'record',
    field: 'courseAccessExpiry',
    warnDays: 30,
    dated: true,
  }),
  Object.freeze({
    kind: 'examDate',
    label: 'Exam',
    keptOn: 'record',
    field: 'examDate',
    warnDays: 7,
    dated: true,
  }),
  Object.freeze({
    kind: 'renewalDue',
    label: 'Renewal due',
    keptOn: 'certification',
    field: 'renewalDate',
    warnDays: 60,
    dated: true,
  }),
  Object.freeze({
    kind: 'portalCheckDate',
    label: 'Check the portal',
    keptOn: 'voucher',
    field: 'portalCheckDate',
    warnDays: 0,
    dated: false,
  }),
]);

export const RECORD_DATE_FIELDS = Object.freeze(['courseAccessExpiry', 'examDate']);

export const CONTENT_HOOKS = Object.freeze(['blogDraft', 'socialPost', 'brainNotes']);

export const PORTAL_CHECK_STEP_DAYS = 14;

export const URGENT_DAYS = 7;

export const LIMITS = Object.freeze({
  name: 200,
  vendor: 100,
  examCode: 40,
  notes: 4000,
  vouchers: 20,
  attempts: 10,
  sparks: 500,
  sparkText: 280,
  sparkMinutes: 1440,
  voucherLabel: 100,
  mailbox: 100,
  folder: 200,
  portal: 100,
  hint: 300,
  domains: 20,
  domain: 60,
  resources: 50,
  resourceLabel: 200,
  hookNote: 500,
  url: 2048,
  ref: 200,
});

// ── words on screen (the browser's own) ───────────────────────────────────

export const KIND_LABELS = Object.freeze({
  earn: 'Earning it',
  renewal: 'Renewing it',
});

export const STATUS_LABELS = Object.freeze({
  holding: 'Holding',
  studying: 'Studying',
  scheduled: 'Scheduled',
  passed: 'Passed',
  failed: 'Failed',
  'expired-unused': 'Expired unused',
});

export const OBTAINED_LABELS = Object.freeze({
  voucher: 'Voucher',
  'portal-preapproval': 'Portal pre-approval',
  'course-registration': 'Course registration',
  'renewal-eligibility': 'Renewal eligibility',
  paid: 'Paid',
});

export const SOURCE_LABELS = Object.freeze({
  mailbox: 'A mailbox',
  'vendor-portal': "A vendor's portal",
  other: 'Somewhere else',
});

export const VOUCHER_STATUS_LABELS = Object.freeze({
  live: 'Live',
  used: 'Used',
  expired: 'Expired',
});

export const HOOK_LABELS = Object.freeze({
  blogDraft: 'Blog draft started',
  socialPost: 'Social post started',
  brainNotes: 'Second Brain notes',
});

export const PRIVATE_BANNER =
  'Private: only you can open this Page. Nothing here is shown on the site, and no agent key can read it.';

/** Said beside every box a code could be pasted into. */
export const NO_CODE_HINT =
  'Never the voucher code itself: write where it is, and the code stays in the email or the portal.';

export const deadlineKind = (kind) => DEADLINE_KINDS.find((k) => k.kind === kind) ?? null;

// ── days ──────────────────────────────────────────────────────────────────

const DAY = /^\d{4}-\d{2}-\d{2}$/;
export const isDayText = (value) => typeof value === 'string' && DAY.test(value);

/** Today (YYYY-MM-DD) on this computer's clock and time zone. */
export function localToday(now = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** The day `days` after `day`. */
export function addDays(day, days) {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** Whole days from `fromDay` to `toDay` (negative when `toDay` is earlier). */
export function daysBetween(fromDay, toDay) {
  const at = (day) => {
    const [y, m, d] = day.split('-').map(Number);
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((at(toDay) - at(fromDay)) / 86_400_000);
}

/** "today", "tomorrow", "in 5 days", "3 days ago". */
export function daysWords(daysLeft) {
  if (daysLeft === 0) return 'today';
  if (daysLeft === 1) return 'tomorrow';
  if (daysLeft === -1) return 'yesterday';
  return daysLeft > 0 ? `in ${daysLeft} days` : `${-daysLeft} days ago`;
}

/**
 * How loudly a deadline shows: red at URGENT_DAYS or less, amber inside its
 * kind's warning time, quiet otherwise. `kind` and `daysLeft` are enough, so
 * the same rule serves a server answer and a date worked out here.
 */
export function deadlineTone({ kind, daysLeft }) {
  if (!Number.isFinite(daysLeft)) return 'calm';
  if (daysLeft <= URGENT_DAYS) return 'urgent';
  const warn = deadlineKind(kind)?.warnDays ?? 0;
  return daysLeft <= warn ? 'warning' : 'calm';
}

/** The colours for each tone, told apart by words too, never by colour alone. */
export const TONE_CLASSES = Object.freeze({
  urgent: 'border-destructive/50 bg-destructive/10 text-destructive',
  warning: 'border-warn-border bg-warn-soft text-warn',
  calm: 'border-border bg-muted text-foreground',
});

export const TONE_WORDS = Object.freeze({ urgent: 'Urgent', warning: 'Soon', calm: '' });

// ── the views over the list ───────────────────────────────────────────────

const list = (value) => (Array.isArray(value) ? value : []);
const isOpen = (row) => OPEN_STATUSES.includes(row?.status);

/** A row has a portal check when it is open and one of its live vouchers has a check day. */
export const hasPortalCheck = (row) =>
  isOpen(row) &&
  list(row.vouchers).some((v) => v.status === 'live' && isDayText(v.portalCheckDate));

/**
 * The live vouchers of an open row whose last day has passed. The server
 * raises no deadline for a day that is gone, so without this the row would
 * only say "No date yet". The status is the owner's to set, never set here.
 */
export const lapsedVouchers = (row, today) =>
  isOpen(row) && isDayText(today)
    ? list(row.vouchers).filter(
        (v) => v.status === 'live' && isDayText(v.expires) && v.expires < today
      )
    : [];

/**
 * The list order (the server's compareRows): the nearest dated deadline
 * first; rows with none after them, those with a portal check first, then
 * by name. A row with only a portal check is never sorted among dated ones.
 */
export function compareRows(a, b) {
  const da = a.nearestDeadline?.date ?? null;
  const db = b.nearestDeadline?.date ?? null;
  if (da && db && da !== db) return da.localeCompare(db);
  if (da && !db) return -1;
  if (!da && db) return 1;
  const pa = hasPortalCheck(a) ? 0 : 1;
  const pb = hasPortalCheck(b) ? 0 : 1;
  if (pa !== pb) return pa - pb;
  return String(a.name).localeCompare(String(b.name)) || String(a.id).localeCompare(String(b.id));
}

/** The Queue: open records of both kinds, nearest dated deadline first. */
export const queueRows = (items) => list(items).filter(isOpen).sort(compareRows);

/** The Passed tab: passed records, most recently changed first. */
export const passedRows = (items) =>
  list(items)
    .filter((row) => row.status === 'passed')
    .sort((a, b) => String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? '')));

/** The Closed tab: records that expired unused, kept for the record. */
export const closedRows = (items) =>
  list(items)
    .filter((row) => row.status === 'expired-unused')
    .sort((a, b) => String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? '')));

/**
 * Portal checks: every live voucher with a check day on an open record,
 * oldest check first. `due` is true once its day has come.
 */
export function portalCheckRows(items, today) {
  const rows = [];
  for (const record of list(items).filter(isOpen)) {
    for (const voucher of list(record.vouchers)) {
      if (voucher.status !== 'live' || !isDayText(voucher.portalCheckDate)) continue;
      rows.push({
        recordId: record.id,
        recordName: record.name,
        voucher,
        due: voucher.portalCheckDate <= today,
        daysLeft: daysBetween(today, voucher.portalCheckDate),
      });
    }
  }
  return rows.sort(
    (a, b) =>
      a.voucher.portalCheckDate.localeCompare(b.voucher.portalCheckDate) ||
      String(a.recordName).localeCompare(String(b.recordName))
  );
}

/**
 * The Vouchers tab: every voucher across all records, filtered by status
 * ('' for all). The earliest booking deadline or expiry first; a voucher
 * with neither after them. A view over the records, not a second store.
 */
export function voucherRows(items, status = '') {
  const firstDay = (v) =>
    [v.bookingDeadline, v.expires].filter(isDayText).sort()[0] ?? '9999-12-31';
  const rows = [];
  for (const record of list(items)) {
    for (const voucher of list(record.vouchers)) {
      if (status && voucher.status !== status) continue;
      rows.push({
        recordId: record.id,
        recordName: record.name,
        recordStatus: record.status,
        voucher,
      });
    }
  }
  return rows.sort(
    (a, b) =>
      firstDay(a.voucher).localeCompare(firstDay(b.voucher)) ||
      String(a.recordName).localeCompare(String(b.recordName))
  );
}

/** A source pointer in one line: where the grant can be found again. */
export function sourceLine(source) {
  const s = source || {};
  if (s.kind === 'mailbox') return [s.mailbox, s.folder].filter(Boolean).join(' › ');
  if (s.kind === 'vendor-portal') return s.portal || s.portalUrl || '';
  return s.hint || '';
}

// ── the form ──────────────────────────────────────────────────────────────

let keySeed = 0;
/** A key for a card on screen only; never sent. */
const nextKey = () => `k${(keySeed += 1)}`;

/** A new voucher card. With no dates yet, its portal check day is filled 14 days ahead. */
export function emptyVoucher(today) {
  return {
    key: nextKey(),
    id: '',
    label: '',
    obtainedVia: 'voucher',
    source: { kind: 'mailbox', mailbox: '', folder: '', portal: '', portalUrl: '', hint: '' },
    bookingDeadline: '',
    expires: '',
    portalCheckDate: addDays(today, PORTAL_CHECK_STEP_DAYS),
    portalCheckedAt: null,
    status: 'live',
  };
}

const emptyHooks = () =>
  Object.fromEntries(CONTENT_HOOKS.map((hook) => [hook, { done: false, note: '' }]));

export function emptyForm() {
  return {
    kind: 'earn',
    name: '',
    vendor: '',
    examCode: '',
    notionUrl: '',
    status: 'holding',
    dates: { courseAccessExpiry: '', examDate: '' },
    vouchers: [],
    study: { targetDate: '', lastStudiedAt: '', domains: '', resources: '' },
    contentHooks: emptyHooks(),
    ambassadorProgramId: '',
    certificationId: '',
    notes: '',
  };
}

const text = (value) => (typeof value === 'string' ? value : '');

/** A stored voucher as its card in the form. */
function voucherForm(v) {
  const source = v.source || {};
  return {
    key: v.id || nextKey(),
    id: text(v.id),
    label: text(v.label),
    obtainedVia: v.obtainedVia ?? 'voucher',
    source: {
      kind: source.kind ?? 'mailbox',
      mailbox: text(source.mailbox),
      folder: text(source.folder),
      portal: text(source.portal),
      portalUrl: text(source.portalUrl),
      hint: text(source.hint),
    },
    bookingDeadline: text(v.bookingDeadline),
    expires: text(v.expires),
    portalCheckDate: text(v.portalCheckDate),
    portalCheckedAt: v.portalCheckedAt ?? null,
    status: v.status ?? 'live',
  };
}

function hooksForm(stored) {
  const hooks = emptyHooks();
  for (const hook of CONTENT_HOOKS) {
    const entry = stored?.[hook];
    if (entry) hooks[hook] = { done: entry.done === true, note: text(entry.note) };
  }
  return hooks;
}

function studyForm(study) {
  const s = study || {};
  return {
    targetDate: text(s.targetDate),
    lastStudiedAt: text(s.lastStudiedAt),
    domains: list(s.domains).join(', '),
    resources: list(s.resources)
      .map((r) => (r.label ? `${r.label} | ${r.url}` : r.url))
      .join('\n'),
  };
}

/** A stored record as the form holds it. */
export function formFromItem(item) {
  const it = item || {};
  return {
    kind: it.kind ?? 'earn',
    name: text(it.name),
    vendor: text(it.vendor),
    examCode: text(it.examCode),
    notionUrl: text(it.notionUrl),
    status: it.status ?? 'holding',
    dates: {
      courseAccessExpiry: text(it.dates?.courseAccessExpiry),
      examDate: text(it.dates?.examDate),
    },
    vouchers: list(it.vouchers).map(voucherForm),
    study: studyForm(it.study),
    contentHooks: hooksForm(it.contentHooks),
    ambassadorProgramId: text(it.ambassadorProgramId),
    certificationId: text(it.certificationId),
    notes: text(it.notes),
  };
}

const dayOrNull = (value) => (text(value).trim() ? value.trim() : null);
const orNull = (value) => (text(value).trim() ? value.trim() : null);

/** "a, b" or one per line → a list of tags. */
export const splitTags = (value) =>
  text(value)
    .split(/[,\n]/)
    .map((t) => t.trim())
    .filter(Boolean);

/** "label | https://…" or a bare address, one per line → study resources. */
export function splitResources(value) {
  return text(value)
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const at = line.lastIndexOf('|');
      if (at === -1) return { label: '', url: line };
      return { label: line.slice(0, at).trim(), url: line.slice(at + 1).trim() };
    });
}

/**
 * A voucher's source as sent: only the boxes its kind shows, so a box hidden
 * after "Where it is" changed is never sent, stored or checked. The hint is
 * always kept.
 */
function sourcePayload(source) {
  const keep = (field, kinds) => (kinds.includes(source.kind) ? source[field].trim() : '');
  return {
    kind: source.kind,
    mailbox: keep('mailbox', ['mailbox']),
    folder: keep('folder', ['mailbox']),
    portal: keep('portal', ['vendor-portal']),
    portalUrl: keep('portalUrl', ['vendor-portal']),
    hint: source.hint.trim(),
  };
}

/**
 * The Certifications link as sent. A renewal sends what the owner typed. A
 * record working toward a certification sends back what is stored (only
 * Mark as passed links one), so a box typed into and then hidden by
 * switching the kind back is never sent.
 */
function certificationPayload(form, stored) {
  if (form.kind === 'renewal') return orNull(form.certificationId);
  return stored?.certificationId ?? null;
}

/**
 * The form as the save's `fields`. The sparks, the attempts, the transition
 * and the record a renewal came from are left out: each is written by its
 * own route, and leaving them out is how a save keeps them as they are. A
 * voucher's `portalCheckedAt` is left out too (only **Checked today** writes it).
 * `stored` is the record being edited (null for a new one).
 */
export function payloadFromForm(form, stored = null) {
  return {
    kind: form.kind,
    name: form.name.trim(),
    vendor: form.vendor.trim(),
    examCode: form.examCode.trim(),
    notionUrl: form.notionUrl.trim(),
    status: form.status,
    dates: {
      courseAccessExpiry: dayOrNull(form.dates.courseAccessExpiry),
      examDate: dayOrNull(form.dates.examDate),
    },
    vouchers: form.vouchers.map((v) => ({
      ...(v.id ? { id: v.id } : {}),
      label: v.label.trim(),
      obtainedVia: v.obtainedVia,
      source: sourcePayload(v.source),
      bookingDeadline: dayOrNull(v.bookingDeadline),
      expires: dayOrNull(v.expires),
      portalCheckDate: dayOrNull(v.portalCheckDate),
      status: v.status,
    })),
    study: {
      targetDate: dayOrNull(form.study.targetDate),
      lastStudiedAt: dayOrNull(form.study.lastStudiedAt),
      domains: splitTags(form.study.domains),
      resources: splitResources(form.study.resources),
    },
    contentHooks: Object.fromEntries(
      CONTENT_HOOKS.map((hook) => [
        hook,
        { done: form.contentHooks[hook].done === true, note: form.contentHooks[hook].note.trim() },
      ])
    ),
    ambassadorProgramId: orNull(form.ambassadorProgramId),
    certificationId: certificationPayload(form, stored),
    notes: form.notes.trim(),
  };
}

/** The voucher cards without their screen-only keys, so a new card alone does not count as a change. */
const comparable = (form) =>
  form && { ...form, vouchers: form.vouchers.map(({ key: _key, ...rest }) => rest) };

export const isDirty = (form, original) =>
  JSON.stringify(comparable(form)) !== JSON.stringify(comparable(original));

/**
 * The statuses the form offers: a new record's starting ones, or the stored
 * status and the ones an ordinary save may move to. `passed` and `failed`
 * are never offered: they are set by Mark as passed and Record a fail (T4).
 */
export function statusChoices(storedStatus) {
  if (!storedStatus) return [...START_STATUSES];
  return [storedStatus, ...(SAVE_TRANSITIONS[storedStatus] ?? [])];
}

/** One line of the change log, by field names only. */
export function describeChange(entry) {
  const when = entry?.at ? new Date(entry.at).toLocaleString() : '';
  const fields = list(entry?.fields).join(', ');
  return `Version ${entry?.version ?? '?'}${when ? `, ${when}` : ''}: ${fields || 'no fields named'}`;
}
