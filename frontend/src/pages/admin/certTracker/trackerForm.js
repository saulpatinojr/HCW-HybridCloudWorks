/**
 * How a stored Cert tracker record becomes the form, and the form a save
 * (#2436, T3b). Split out of trackerModel.js so each file stays small. Pure:
 * nothing here reads or writes anything.
 *
 * THERE IS NO FIELD FOR A VOUCHER CODE. A voucher holds only where its code
 * already is, and the server refuses text shaped like one.
 */
import { emptyExam, examForm, examPayload } from './examDetails';
import {
  CONTENT_HOOKS,
  PORTAL_CHECK_STEP_DAYS,
  addDays,
  START_STATUSES,
  SAVE_TRANSITIONS,
} from './trackerModel';

const list = (value) => (Array.isArray(value) ? value : []);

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
    exam: emptyExam(),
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
    exam: examForm(it.exam),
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
 * `stored` is the record being edited (null for a new one). `keepsExam` is
 * false while the server is older than the exam's hours and place: it would
 * refuse a save that names them.
 */
export function payloadFromForm(form, stored = null, { keepsExam = true } = {}) {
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
    ...(keepsExam ? { exam: examPayload(form) } : {}),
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
 * are never offered: they are set by Mark as passed and Record a fail.
 */
export function statusChoices(storedStatus) {
  if (!storedStatus) return [...START_STATUSES];
  return [storedStatus, ...(SAVE_TRANSITIONS[storedStatus] ?? [])];
}
