/**
 * watch.js — once an hour, is there server code on main that the last
 * successful server deploy did not include? (#1971)
 *
 * Two reads of GitHub's public REST API, with no token, the way the delivery
 * monitor watch (timers/delivery-monitor-watch.js) and the lab drift check
 * (labs/drift.js) already read this public repository, through the same
 * pinned, redirect-refusing, size-capped fetch:
 *
 *   1. actions/workflows/deploy-functions.yml/runs?branch=main&per_page=10
 *      The ten newest runs on main, with no status filter. Then each
 *      candidate is read by its id (actions/runs/:id), newest first, and the
 *      first whose own record says completed and success is the deploy: the
 *      commit it deployed and that commit's time. Only runs on main count
 *      (the workflow's environment refuses every other branch anyway).
 *      WHY NOT `status=success`: that filter is answered from a search index
 *      that lags, and has named the previous deploy for a while after a newer
 *      one finished (CHANGELOG, #1205 and #1564); scripts/lib/
 *      deploy-drift-github.mjs stopped asking it for the same reason. The
 *      unfiltered listing can be stale too, so a row it shows as a success,
 *      queued or in progress is read by id; a row it already shows as
 *      finished without success is passed over. The reads stop at the first
 *      success, so a usual hour costs three calls (list, one run, commits)
 *      against the 60-an-hour anonymous limit; ten runs read one by one is
 *      the worst case. No success among the ten means "no deploy found",
 *      said quietly, with no paging.
 *      SIZE: a run row is about 14 KB, so ten are about 140 KB and one run
 *      read by id about 14 KB, well under the fetch's 512 KB cap (thirty
 *      rows came to about 410 KB, which is why the list is kept short).
 *   2. commits?sha=main&path=functions&since=<that time>
 *      The commits on main under functions/ from then on, less the deployed
 *      commit itself.
 *
 * TWO ASSUMPTIONS, said plainly.
 *   - Main is squash-merged. `since` filters on the committer date, and the
 *     comparison below uses the committer date too; the deploy run's
 *     `head_commit.timestamp` is the same instant on a squash merge (GitHub
 *     writes the commit at merge time, as author and committer). So main's
 *     commits are in merge order and "since the deployed commit's time" is
 *     "after it". A merge commit or a rebase that kept old dates would break
 *     this, and none is used on main.
 *   - The deploy taken is the newest-listed successful run. A re-run of an
 *     older run (a rollback to an earlier commit) is created earlier, so it
 *     is not seen: the watch goes on believing the newer commit is live, and
 *     says nothing about server code the rollback took away.
 *
 * The answer is stored in admin_config/server_deploy_watch; the Dashboard
 * and the Telegram reminder both read it through server-deploy/attention.js.
 * Nothing from GitHub's answer is stored but counts, commit ids, a run id and
 * times: no commit title, so a hostile title cannot write the owner's message.
 *
 * Run from checkAgentHealth (timers/agent-health.js), which is armed and runs
 * every five minutes; this reads GitHub at most once per WATCH_INTERVAL_MS.
 * No new timer, no new secret.
 *
 * A FAILED READ IS QUIET. It is recorded (`lastError`, a code and a fixed
 * sentence) and logged at warn with its code only; `lastSuccessAt` is not
 * moved, so after STALE_AFTER_MS the reminder goes away rather than stand on
 * old facts (attention.js). Never thrown.
 *
 * A READ, THEN A WRITE DECIDED FROM IT, so the record is written under the
 * ETag it was read with; a 412 or 409 means another instance wrote first and
 * this one leaves it. After a good read the reminder row on the sheet is
 * brought in line at once (reminder-rows.js), so it does not wait for the
 * next day's reminders run to appear or to go.
 */
import { ADMIN_CONFIG_PARTITION } from '../cosmos-client.js';
import { isLostWriteRace } from '../cosmos-precondition.js';
import { API_ORIGIN, API_PATH_PREFIX, REPO_REF } from '../cms/repo-draft.js';
import {
  GITHUB_FETCH_TIMEOUT_MS,
  MAX_API_BYTES,
  RepoSourceError,
  fetchPinned,
} from '../cms/repo-draft-source.js';
import { errorCode, isAuthoredError, storedFailure } from '../http/error-response.js';
import {
  DEPLOY_WORKFLOW,
  SERVER_DEPLOY_WATCH_DOC_ID,
  SERVER_DEPLOY_WATCH_DOC_TYPE,
  SERVER_PATH,
  msOf,
} from './attention.js';
import { syncServerDeployReminders } from './reminder-rows.js';

const CONTAINER = 'admin_config';
const PK = { partitionKey: ADMIN_CONFIG_PARTITION };
const MINUTE_MS = 60 * 1000;
const GITHUB_JSON = 'application/vnd.github+json';
const SHA = /^[0-9a-f]{40}$/;

/** A little under an hour, so a five-minute timer that starts late does not slip to sixty-five. */
export const WATCH_INTERVAL_MS = 55 * MINUTE_MS;
/** Runs listed, of any status; the newest successful one among them is the deploy. */
export const RUNS_PER_READ = 10;
/** Commits asked for. More than this waiting is said as "30 or more". */
export const COMMITS_PER_READ = 30;

async function getJson(fetchImpl, path, timeoutMs) {
  const bytes = await fetchPinned(fetchImpl, `${API_ORIGIN}${API_PATH_PREFIX}${path}`, {
    accept: GITHUB_JSON,
    maxBytes: MAX_API_BYTES,
    timeoutMs,
  });
  try {
    return JSON.parse(bytes.toString('utf8'));
  } catch {
    throw new RepoSourceError('GitHub answered with something that is not JSON.', { code: 'UPSTREAM_SHAPE' });
  }
}

/**
 * One run read by id as `{ runId, sha, atMs }` when its own record says it
 * completed with success, or null when it did not (yet).
 */
export function deployOf(run) {
  if (run?.status !== 'completed' || run?.conclusion !== 'success') return null;
  const runId = run?.id;
  const sha = run?.head_sha;
  const atMs = msOf(run?.head_commit?.timestamp);
  if (!Number.isSafeInteger(runId) || runId <= 0 || !SHA.test(String(sha)) || !Number.isFinite(atMs)) {
    throw new RepoSourceError('A successful deploy run is missing its commit.', { code: 'UPSTREAM_SHAPE' });
  }
  return { runId, sha, atMs };
}

/**
 * The ids worth reading from the listing (newest first, as GitHub lists
 * them): every row except one the listing already shows as finished without
 * success. A listed success, queued or in-progress row is read by id,
 * because the listing can lag behind the run's own record.
 */
export function candidateRunIds(rows) {
  if (!Array.isArray(rows)) throw new RepoSourceError('The run list is not a list.', { code: 'UPSTREAM_SHAPE' });
  return rows
    .filter((row) => !(row?.status === 'completed' && row?.conclusion !== 'success'))
    .map((row) => row?.id)
    .filter((id) => Number.isSafeInteger(id) && id > 0);
}

/** The newest successful deploy among the listed runs, each read by id; null when none. */
async function findDeploy(d, rows) {
  for (const id of candidateRunIds(rows)) {
    const deploy = deployOf(await getJson(d.fetchImpl, `actions/runs/${id}`, d.timeoutMs));
    if (deploy) return deploy;
  }
  return null;
}

/**
 * The server commits on main after the deployed one, from GitHub's list
 * (newest first): `{ count, truncated, oldestMs, newestMs }`. When the page
 * is full, `oldestMs` is the deploy's time, the earliest a waiting merge can be.
 */
export function pendingCommits(rows, deploy, perRead = COMMITS_PER_READ) {
  if (!Array.isArray(rows)) throw new RepoSourceError('The commit list is not a list.', { code: 'UPSTREAM_SHAPE' });
  const times = [];
  for (const row of rows) {
    const sha = row?.sha;
    const atMs = msOf(row?.commit?.committer?.date);
    if (!SHA.test(String(sha)) || !Number.isFinite(atMs)) {
      throw new RepoSourceError('A commit is missing its id or time.', { code: 'UPSTREAM_SHAPE' });
    }
    if (sha !== deploy.sha && atMs >= deploy.atMs) times.push(atMs);
  }
  // GitHub lists newest first, so a full page may not reach the oldest
  // waiting merge. Then the deploy's own time stands in for it: every
  // waiting merge came after it, so the reminder is never later than it
  // should be.
  const truncated = rows.length >= perRead;
  const oldestSeen = times.length ? Math.min(...times) : null;
  return {
    count: times.length,
    truncated,
    oldestMs: truncated && times.length ? deploy.atMs : oldestSeen,
    newestMs: times.length ? Math.max(...times) : null,
  };
}

/** The fields one good read stores. */
async function readGitHub(d) {
  const runQuery = new URLSearchParams({ branch: REPO_REF, per_page: String(RUNS_PER_READ) });
  const runs = await getJson(d.fetchImpl, `actions/workflows/${DEPLOY_WORKFLOW}/runs?${runQuery}`, d.timeoutMs);
  const deploy = await findDeploy(d, runs?.workflow_runs);
  if (!deploy) {
    // No success in the list: what "deployed" means is not known, so nothing
    // is said rather than counting all of main as waiting.
    throw new RepoSourceError('No successful deploy is among the newest runs.', { code: 'NO_DEPLOY_FOUND' });
  }
  const commitQuery = new URLSearchParams({
    sha: REPO_REF,
    path: SERVER_PATH,
    since: new Date(deploy.atMs).toISOString(),
    per_page: String(COMMITS_PER_READ),
  });
  const commits = await getJson(d.fetchImpl, `commits?${commitQuery}`, d.timeoutMs);
  const pending = pendingCommits(commits, deploy);
  return {
    deployRunId: deploy.runId,
    deployedSha: deploy.sha,
    deployedAt: new Date(deploy.atMs).toISOString(),
    pendingCount: pending.count,
    pendingTruncated: pending.truncated,
    oldestPendingAt: pending.oldestMs === null ? null : new Date(pending.oldestMs).toISOString(),
    newestPendingAt: pending.newestMs === null ? null : new Date(pending.newestMs).toISOString(),
  };
}

/** What a failed read stores: a code and a sentence written in this repository. */
function describeReadError(error) {
  const sentence = storedFailure(error, 'The server deploy state could not be read from GitHub.').slice(0, 300);
  return isAuthoredError(error) && error.code ? `${error.code}: ${sentence}` : sentence;
}

async function writeRecord(d, current, next) {
  try {
    if (current) await d.store.replaceDocIfMatch(CONTAINER, { ...next, _etag: current._etag }, PK);
    else await d.store.createDoc(CONTAINER, next);
  } catch (error) {
    if (isLostWriteRace(error)) return false;
    throw error;
  }
  return true;
}

/** Bring the reminder row in line after a good read. Never throws. */
async function syncRow(d) {
  try {
    const summary = await d.syncReminders({ store: d.store, now: d.now, log: d.log });
    return Boolean(summary?.synced);
  } catch (error) {
    d.log.warn?.(`[server-deploy-watch] the reminder row could not be synced (${errorCode(error)}); the daily run tries again`);
    return false;
  }
}

/**
 * Read GitHub at most once per WATCH_INTERVAL_MS and store the answer.
 * Never throws on a failed GitHub read.
 *
 * @returns {Promise<{ checked: boolean, reason?: string, pending?: number|null, written?: boolean }>}
 */
async function checkIfDue(d) {
  const at = d.now();
  const atMs = at.getTime();
  const current = await d.store.readDoc(CONTAINER, SERVER_DEPLOY_WATCH_DOC_ID, ADMIN_CONFIG_PARTITION);
  const lastAttemptMs = msOf(current?.lastAttemptAt);
  if (Number.isFinite(lastAttemptMs) && atMs - lastAttemptMs < WATCH_INTERVAL_MS) {
    return { checked: false, reason: 'not due' };
  }
  const { _etag, _rid, _self, _attachments, _ts, ...kept } = current ?? {};
  const base = {
    ...kept,
    id: SERVER_DEPLOY_WATCH_DOC_ID,
    configScope: ADMIN_CONFIG_PARTITION,
    docType: SERVER_DEPLOY_WATCH_DOC_TYPE,
    lastAttemptAt: at.toISOString(),
  };
  let next;
  let ok = false;
  try {
    next = { ...base, ...(await readGitHub(d)), lastSuccessAt: at.toISOString(), lastError: null };
    ok = true;
  } catch (error) {
    d.log.warn?.(`[server-deploy-watch] the deploy state could not be read (${errorCode(error)}); the next hourly read tries again`);
    next = { ...base, lastError: describeReadError(error) };
  }
  const written = await writeRecord(d, current, next);
  const synced = ok && written ? await syncRow(d) : false;
  return { checked: true, ok, pending: ok ? next.pendingCount : null, written, synced };
}

/**
 * @param {object} deps
 * @param {object} deps.store
 * @param {typeof fetch} [deps.fetch]
 * @param {() => Date} [deps.now]
 * @param {object} [deps.log]
 * @param {number} [deps.timeoutMs]
 * @param {Function} [deps.syncReminders] the reminder row's sync (reminder-rows.js)
 */
export function createServerDeployWatch({
  store,
  fetch: fetchImpl = globalThis.fetch,
  now = () => new Date(),
  log = {},
  timeoutMs = GITHUB_FETCH_TIMEOUT_MS,
  syncReminders = syncServerDeployReminders,
}) {
  const d = { store, fetchImpl, now, log, timeoutMs, syncReminders };
  return { checkIfDue: () => checkIfDue(d) };
}
