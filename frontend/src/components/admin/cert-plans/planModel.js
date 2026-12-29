/**
 * Exam dates and vouchers as the admin forms and the Dates tab hold them. The
 * server's rules are functions/src/lib/cert-plans/fields.js; a form checks
 * the two or three a person can get wrong, and the server checks them all.
 */
import { DEFAULT_TIME_ZONE, timesProblem } from '@/lib/wallTime';

export const EMPTY_EXAM = Object.freeze({
  certificationId: '',
  name: '',
  date: '',
  startTime: '',
  endTime: '',
  timeZone: DEFAULT_TIME_ZONE,
  place: '',
  voucherId: '',
  status: 'booked',
  notes: '',
});

export const EMPTY_VOUCHER = Object.freeze({
  certificationId: '',
  name: '',
  covers: '',
  expiresOn: '',
  used: false,
  codeAt: '',
  notes: '',
});

export const EXAM_STATUS_CHOICES = Object.freeze([
  { id: 'booked', label: 'Booked' },
  { id: 'passed', label: 'Passed' },
  { id: 'missed', label: 'Not passed' },
  { id: 'cancelled', label: 'Canceled' },
]);

const EMPTY = Object.freeze({ exams: EMPTY_EXAM, vouchers: EMPTY_VOUCHER });

/** The form for `record`, or an empty one with what is already known (`start`) filled in. */
export function planForm(type, record, start = {}) {
  const empty = EMPTY[type];
  const from = record || start;
  const form = Object.fromEntries(
    Object.keys(empty).map((key) => [
      key,
      from[key] === undefined || from[key] === '' ? empty[key] : from[key],
    ])
  );
  return form;
}

/** What stops this form from being saved, as a sentence, or ''. */
export function planProblem(type, form) {
  if (!form.name.trim())
    return type === 'exams' ? 'Give the exam a name.' : 'Give the voucher a name.';
  if (type === 'exams') return form.date ? timesProblem(form) || '' : 'Pick the day of the exam.';
  return form.expiresOn ? '' : 'Pick the last day the voucher is good.';
}

/** The fields a save sends: an exam with no start names no zone either. */
export function planFields(type, form) {
  if (type === 'vouchers' || form.startTime) return { ...form };
  return { ...form, endTime: '', timeZone: '' };
}

const DAY_MS = 24 * 60 * 60 * 1000;
const nameKey = (value) =>
  String(value || '')
    .trim()
    .toLowerCase();

/** The exam that stands for a certification: the next one still to sit, else the latest. */
function examOf(exams, today) {
  const live = exams.filter((exam) => exam.status !== 'cancelled');
  const [next] = live
    .filter((exam) => exam.status === 'booked' && exam.date >= today)
    .sort((a, b) => a.date.localeCompare(b.date));
  return next || live.sort((a, b) => b.date.localeCompare(a.date))[0] || null;
}

/** The voucher that pays for that exam, else the first one still good. */
function voucherOf(vouchers, exam, today) {
  const paying = exam?.voucherId && vouchers.find((voucher) => voucher.id === exam.voucherId);
  if (paying) return paying;
  return (
    vouchers
      .filter((voucher) => !voucher.used && voucher.expiresOn >= today)
      .sort((a, b) => a.expiresOn.localeCompare(b.expiresOn))[0] || null
  );
}

/**
 * One row for each certification that has a date, and for each exam or
 * voucher that belongs to none yet: what runs out, the exam booked and the
 * voucher that pays, soonest first.
 *
 * @param {{ certs: { id: string, name: string, endsOn: string }[], exams: object[], vouchers: object[], today: string }} input
 */
export function dateRows({ certs, exams, vouchers, today }) {
  const certOf = (record) =>
    certs.find((cert) => cert.id === record.certificationId) ||
    certs.find((cert) => nameKey(cert.name) === nameKey(record.name));
  const rows = new Map(
    certs.map((cert) => [cert.id, { key: cert.id, name: cert.name, cert, exams: [], vouchers: [] }])
  );
  const rowFor = (record) => {
    const cert = certOf(record);
    const key = cert ? cert.id : `name:${nameKey(record.name)}`;
    if (!rows.has(key))
      rows.set(key, { key, name: record.name, cert: null, exams: [], vouchers: [] });
    return rows.get(key);
  };
  for (const exam of exams) rowFor(exam).exams.push(exam);
  for (const voucher of vouchers) {
    const payer = exams.find(
      (exam) => exam.voucherId === voucher.id && exam.status !== 'cancelled'
    );
    rowFor(voucher.certificationId || !payer ? voucher : payer).vouchers.push(voucher);
  }
  return [...rows.values()]
    .map((row) => {
      const exam = examOf(row.exams, today);
      return { ...row, exam, voucher: voucherOf(row.vouchers, exam, today) };
    })
    .filter((row) => row.cert?.endsOn || row.exam || row.voucher || row.vouchers.length > 0)
    .map((row) => ({ ...row, next: nextDay(row, today) }))
    .sort(
      (a, b) => (a.next || '9999').localeCompare(b.next || '9999') || a.name.localeCompare(b.name)
    );
}

/** The first day that matters on a row: the exam to sit, the voucher or the certification running out. */
function nextDay({ cert, exam, voucher }, today) {
  const days = [
    exam?.status === 'booked' && exam.date >= today ? exam.date : '',
    voucher && !voucher.used ? voucher.expiresOn : '',
    cert?.endsOn || '',
  ].filter(Boolean);
  return days.sort().at(0) || '';
}

const LONG = new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeZone: 'UTC' });
export const longDay = (day) => (day ? LONG.format(new Date(`${day}T00:00:00.000Z`)) : '');

/** True for an exam that is booked and still to come. */
const booked = (exam, today) => exam?.status === 'booked' && exam.date >= today;

/** A booked exam, and whether it comes too late for the certification it renews. */
function examWords(exam, ends) {
  const late = Boolean(ends) && exam.date > ends;
  const after = late ? `, after it runs out on ${longDay(ends)}` : '';
  return { words: `Exam on ${longDay(exam.date)}${after}`, warn: late };
}

/** The day a certification runs out, or ran out. */
function endWords(ends, today) {
  if (ends < today) return { words: `Ran out ${longDay(ends)}`, warn: true };
  const soon = Date.parse(ends) - Date.parse(today) < 90 * DAY_MS;
  return { words: `Runs out ${longDay(ends)}${soon ? ', no exam booked' : ''}`, warn: soon };
}

/** What to know about a row in a few words, and whether it needs a look. */
export function rowWords({ cert, exam, voucher }, today) {
  const ends = cert?.endsOn;
  if (booked(exam, today)) return examWords(exam, ends);
  const unused = voucher && !voucher.used;
  // A certification that ran out comes first, then whichever ends sooner.
  if (unused && (!ends || (ends >= today && voucher.expiresOn < ends))) {
    return { words: `Voucher runs out ${longDay(voucher.expiresOn)}`, warn: false };
  }
  if (ends) return endWords(ends, today);
  return { words: exam ? `Exam on ${longDay(exam.date)}` : 'Voucher used', warn: false };
}

/** The twelve months the track shows, from the month `today` is in. */
export function trackMonths(today) {
  const [year, month] = today.split('-').map(Number);
  return Array.from({ length: 12 }, (_, i) => new Date(Date.UTC(year, month - 1 + i, 1)));
}

/** How far along the twelve months a day is, from 0 to 100. */
export function trackAt(day, today) {
  const [year, month] = today.split('-').map(Number);
  const from = Date.UTC(year, month - 1, 1);
  const to = Date.UTC(year + 1, month - 1, 1);
  const at = Date.parse(`${day}T00:00:00.000Z`);
  return Math.min(100, Math.max(0, ((at - from) / (to - from)) * 100));
}
