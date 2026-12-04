/**
 * The server deploy's row on the reminders sheet (#1971): while server code
 * on main waits for a deploy, one row the daily `sendReminders` timer says on
 * Telegram, due the day after the oldest waiting merge, then weekly while it
 * waits. It goes once a deploy of main succeeds.
 *
 * Kept the way the credential register's and Ambassador's rows are
 * (reminders/provided-rows.js): an editor cannot change or silence it, and
 * the timer's stamps survive a sync while the row's due date and title stay
 * the same, so nothing is said twice. More merges on top of a waiting one
 * keep the same due date (the oldest merge's), so they do not start the
 * reminder again; the first merge after a deploy starts a new one.
 *
 * Synced by the daily reminders run (reminders/providers.js) and after each
 * good hourly read (server-deploy/watch.js).
 */
import { MAX_NOTES_LENGTH, PROVIDED_ROWS } from '../reminders/settings.js';
import { readReminderDoc, syncProvidedRows } from '../reminders/provided-rows.js';
import { ADMIN_CONFIG_PARTITION } from '../cosmos-client.js';
import {
  SERVER_DEPLOY_WATCH_DOC_ID,
  STALE_AFTER_MS,
  msOf,
  serverDeployAttention,
} from './attention.js';

const PROVIDER = PROVIDED_ROWS.find(({ keeper }) => keeper === 'the server deploy check');
export const SERVER_DEPLOY_ROW_PREFIX = PROVIDER.prefix;
/** The one row's id: the same every day, so its stamps are kept. */
export const SERVER_DEPLOY_ROW_ID = `${SERVER_DEPLOY_ROW_PREFIX}main`;

const KEPT =
  'The server deploy check keeps this row: it goes once a run of Deploy Functions on main succeeds. An edit made to it here is replaced at the next sync.';

export const isServerDeployRow = (row) =>
  typeof row?.id === 'string' && row.id.startsWith(SERVER_DEPLOY_ROW_PREFIX);

/** The rows wanted on the sheet, from the attention items: none, or one. */
export function wantedServerDeployRows(items) {
  return items.slice(0, PROVIDER.reserved).map((item) => ({
    id: SERVER_DEPLOY_ROW_ID,
    title: item.title,
    dueDate: item.due,
    leadDays: item.leadDays,
    notes: [item.detail, KEPT].join('\n\n').slice(0, MAX_NOTES_LENGTH),
    url: item.href,
    done: false,
    notified: {},
  }));
}

/**
 * How long a row is left as it is while GitHub cannot be read. Removing the
 * row as soon as the read goes stale (three hours) would drop the timer's
 * stamps, and the row would be said again on the day GitHub answers. So for
 * the first day without a good read the sheet is left alone; after that the
 * row goes, as the Dashboard item already has, rather than stand on old facts.
 */
export const KEEP_WHILE_UNREAD_MS = 24 * 60 * 60 * 1000;

/** True when the last good read is stale for the Dashboard but under a day old. */
export function unreadButRecent(record, nowMs) {
  const readMs = msOf(record?.lastSuccessAt);
  if (!Number.isFinite(readMs)) return false;
  const age = nowMs - readMs;
  return age > STALE_AFTER_MS && age <= KEEP_WHILE_UNREAD_MS;
}

/** The stored record of the hourly read. */
export const readServerDeployRecord = (store) =>
  store.readDoc('admin_config', SERVER_DEPLOY_WATCH_DOC_ID, ADMIN_CONFIG_PARTITION);

/**
 * Bring the row on the sheet in line with what the last read found. The
 * same summary as the other providers' syncs; throws only on a store error
 * that is not a lost race.
 */
export async function syncServerDeployReminders({ store, now = () => new Date(), log = {}, attempts, sleep }) {
  const plan = async () => {
    const [reminderDoc, record] = await Promise.all([readReminderDoc(store), readServerDeployRecord(store)]);
    const nowMs = now().getTime();
    // GitHub unread for a few hours: leave the row and its stamps as they are.
    if (unreadButRecent(record, nowMs)) return { skip: 'unread' };
    // A missing record, or one unread for over a day, wants no row: no
    // reminder rather than a false one (attention.js).
    return { reminderDoc, wanted: wantedServerDeployRows(serverDeployAttention(record, nowMs)) };
  };
  return syncProvidedRows({
    store,
    label: 'serverDeployReminders',
    isMine: isServerDeployRow,
    plan,
    log,
    ...(attempts ? { attempts } : {}),
    ...(sleep ? { sleep } : {}),
  });
}
