/**
 * attention.js — whether server code on main is waiting for a deploy, worked
 * out once (#1971). Read by the Dashboard's waiting list
 * (decision-center/sources.js) and by the Telegram reminder row
 * (server-deploy/reminder-rows.js), so the two can never disagree.
 *
 * WHY. A merge to main deploys the website by itself; the server (the
 * Functions app) is deployed only when the owner runs deploy-functions.yml
 * by hand and approves it. Until then the live website can ask for server
 * code that is not live (#1964). Owner decision 2026-12-04: such a merge
 * puts a reminder on the Dashboard and on Telegram, and the reminder goes
 * once a deploy of main succeeds.
 *
 * The facts come from the hourly read in server-deploy/watch.js, stored in
 * admin_config/server_deploy_watch. This file never reads anything itself.
 *
 * NO REMINDER RATHER THAN A FALSE ONE. A record that is missing, or whose
 * last good read of GitHub is older than STALE_AFTER_MS, says nothing: a
 * deploy may have happened since, and a reminder for a deploy already done
 * is the false kind.
 */
import { dateOnly } from '../reminders/calendar.js';

export const SERVER_DEPLOY_WATCH_DOC_ID = 'server_deploy_watch';
export const SERVER_DEPLOY_WATCH_DOC_TYPE = 'server_deploy_watch';

/** The workflow that deploys the server, by the file name GitHub's runs endpoint takes. */
export const DEPLOY_WORKFLOW = 'deploy-functions.yml';
/**
 * Where the owner starts and approves that deploy. The Dashboard's copy is
 * frontend/src/lib/itemLinks.js; its test holds the two together.
 */
export const DEPLOY_WORKFLOW_URL = `https://github.com/saulpatinojr/HCW-HybridCloudWorks/actions/workflows/${DEPLOY_WORKFLOW}`;

/** The folder whose changes need a server deploy. */
export const SERVER_PATH = 'functions';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/** Older than this, the last good read no longer vouches for anything (three missed hourly reads). */
export const STALE_AFTER_MS = 3 * HOUR_MS;

/** Waiting longer than this, the Dashboard item is high priority. */
export const HIGH_AFTER_MS = DAY_MS;

/** The one item's fixed words. The title never changes, so the reminder row keeps its stamps. */
export const SERVER_DEPLOY_TITLE = 'Server changes are waiting for a deploy';

const ISO_DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,9})?(Z|[+-]\d{2}:?\d{2})$/;

/** Epoch ms of a stored ISO instant, or NaN. */
export const msOf = (value) =>
  typeof value === 'string' && ISO_DATE_TIME.test(value) ? Date.parse(value) : Number.NaN;

const merges = (count, truncated) => {
  const number = truncated ? `${count} or more` : String(count);
  return count === 1 && !truncated ? '1 merge' : `${number} merges`;
};

/** A time as `YYYY-MM-DD HH:MM`, in UTC. */
const utcMinute = (ms) => new Date(ms).toISOString().slice(0, 16).replace('T', ' ');

/**
 * The items waiting on the owner: none, or one.
 *
 * Each item: `{ key, title, detail, since, due, leadDays, href, count,
 * truncated, high }`. `since` is when the oldest undeployed server change
 * reached main; `due` is the next day (YYYY-MM-DD), so the daily Telegram
 * check says it the morning after the merge rather than calling a merge
 * from an hour ago overdue.
 *
 * @param {object|null} record admin_config/server_deploy_watch
 * @param {number} nowMs
 */
export function serverDeployAttention(record, nowMs) {
  if (!record || typeof record !== 'object') return [];
  const readMs = msOf(record.lastSuccessAt);
  if (!Number.isFinite(readMs) || nowMs - readMs > STALE_AFTER_MS || readMs - nowMs > STALE_AFTER_MS) return [];
  const count = record.pendingCount;
  if (!Number.isSafeInteger(count) || count <= 0) return [];
  const sinceMs = msOf(record.oldestPendingAt);
  if (!Number.isFinite(sinceMs)) return [];
  const truncated = record.pendingTruncated === true;
  return [
    {
      key: 'server-deploy',
      title: SERVER_DEPLOY_TITLE,
      detail:
        `${merges(count, truncated)} to main changed server code (${SERVER_PATH}/) since the last successful server deploy, ` +
        `${truncated ? 'waiting since the deploy at' : 'the oldest at'} ${utcMinute(sinceMs)} UTC. ` +
        'Run Deploy Functions on main and approve it; this goes once that run succeeds.',
      since: new Date(sinceMs).toISOString(),
      due: dateOnly(sinceMs + DAY_MS),
      leadDays: 0,
      href: DEPLOY_WORKFLOW_URL,
      count,
      truncated,
      high: nowMs - sinceMs > HIGH_AFTER_MS,
    },
  ];
}
