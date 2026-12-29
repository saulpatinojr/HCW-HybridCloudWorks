/**
 * cert-retirements/record.js: the one document that keeps what the providers'
 * pages said, `admin_config/cert_retirements`, and the rules for bringing it
 * up to date. The watch writes it; the Calendar and the Learn pages read it.
 *
 *   providers: { azure: { checkedAt, readAt, unread, unreadSince, toldAt }, ... }
 *   items:     [{ id, provider, code, name, retiresOn, inEnglish, otherDay, url,
 *                 source, evidence, dateSeenOn, lastSeenOn, misses }]
 *
 * `checkedAt` is the last try and `readAt` the last time every page was read.
 * `inEnglish` and `otherDay` are what dates.js says of a page with two days.
 * `source` is the page the date was read from; `url` is the certification's own.
 * `dateSeenOn` is the day this date was first read, so that a retirement
 * found late (or moved closer) is still announced, on the day it was found.
 */
/**
 * The partition every admin_config document is in: cosmos-client.js's
 * ADMIN_CONFIG_PARTITION, written out because the content manifest's script
 * loads this file (through public-reads.js) without the database library.
 * cert-retirements.test.js holds the two together.
 */
export const PARTITION = 'admin_config';

export const CERT_RETIREMENTS_DOC_ID = 'cert_retirements';
export const CERT_RETIREMENTS_CONTAINER = 'admin_config';

/** How long before the last day the Calendar says that a certification is retiring. */
export const NOTICE_DAYS = 7;

/** Reads in a row that must not find a retirement before it is taken off. One bad page is not a change of plan. */
export const MISSES_TO_DROP = 3;
/** How long a retirement is kept once its day has passed. */
const KEEP_DAYS = 400;

const DAY_MS = 24 * 60 * 60 * 1000;
const dayBefore = (day, days) => new Date(Date.parse(`${day}T00:00:00.000Z`) - days * DAY_MS).toISOString().slice(0, 10);

/** The stored document, or null before the first read. */
export const readRetirements = (store) =>
  store.readDoc(CERT_RETIREMENTS_CONTAINER, CERT_RETIREMENTS_DOC_ID, PARTITION);

const itemsOf = (record) => (Array.isArray(record?.items) ? record.items : []);

/** A provider's retirements that are still to come, soonest first. */
export const comingFor = (record, provider, today) =>
  itemsOf(record)
    .filter((item) => item.provider === provider && item.retiresOn >= today)
    .sort((a, b) => a.retiresOn.localeCompare(b.retiresOn) || a.name.localeCompare(b.name));

/** Every retirement kept, for the Calendar. */
export const allRetirements = itemsOf;

/** The day the Calendar announces a retirement: a week before, or the day it was found if that is later. */
export function noticeDay({ retiresOn, dateSeenOn }) {
  const weekBefore = dayBefore(retiresOn, NOTICE_DAYS);
  return dateSeenOn > weekBefore && dateSeenOn <= retiresOn ? dateSeenOn : weekBefore;
}

/** A retirement read today, with what is already known about it kept. */
function seenItem(before, found, provider, today) {
  const sameDay = before?.retiresOn === found.retiresOn;
  return {
    id: found.id,
    provider,
    code: found.code ?? before?.code ?? null,
    name: found.name,
    retiresOn: found.retiresOn,
    inEnglish: found.inEnglish === true,
    otherDay: found.otherDay ?? null,
    url: found.url,
    source: found.source,
    evidence: found.evidence,
    dateSeenOn: sameDay ? before.dateSeenOn : today,
    lastSeenOn: today,
    misses: 0,
  };
}

/** A retirement not found today: kept as it is, or null when it has been gone for long enough. */
function missingItem(item, { today, unread }) {
  // Its day has passed: the page rightly stops saying it.
  if (item.retiresOn < today) return item.retiresOn >= dayBefore(today, KEEP_DAYS) ? item : null;
  // The page it came from could not be read, which says nothing about the retirement.
  if (unread.includes(item.source)) return item;
  const misses = (item.misses || 0) + 1;
  return misses >= MISSES_TO_DROP ? null : { ...item, misses };
}

/**
 * The record after one provider was read.
 *
 * @param {object|null} record the stored document
 * @param {string} provider
 * @param {{ found: object[], unread: string[] }} reading what its pages said, and the pages that could not be read
 * @param {string} atIso
 */
export function withReading(record, provider, { found, unread }, atIso) {
  const today = atIso.slice(0, 10);
  const mine = itemsOf(record).filter((item) => item.provider === provider);
  const others = itemsOf(record).filter((item) => item.provider !== provider);
  const seen = found.map((one) => seenItem(mine.find(({ id }) => id === one.id), one, provider, today));
  const kept = mine
    .filter(({ id }) => !found.some((one) => one.id === id))
    .map((item) => missingItem(item, { today, unread }))
    .filter(Boolean);
  const before = record?.providers?.[provider];
  const state =
    unread.length > 0
      ? { readAt: before?.readAt ?? null, unread, unreadSince: before?.unreadSince ?? atIso, toldAt: before?.toldAt ?? null }
      : { readAt: atIso, unread: [], unreadSince: null, toldAt: null };
  return {
    ...record,
    id: CERT_RETIREMENTS_DOC_ID,
    configScope: PARTITION,
    providers: { ...record?.providers, [provider]: { checkedAt: atIso, ...state } },
    items: [...others, ...seen, ...kept],
  };
}
