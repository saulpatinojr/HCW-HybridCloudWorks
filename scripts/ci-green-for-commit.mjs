/**
 * Refuse a Functions deploy until the `CI` workflow is green on the commit
 * being deployed.
 *
 * ## Why (owner instruction 2026-12-25)
 *
 * `deploy-functions.yml` is started by hand and deploys whatever commit
 * `main` pointed at when it was started. On 2026-12-24 two deploys were
 * started seconds after a merge, while the `CI` run on that commit (the tests
 * that run on a push to `main`) was still going. Both ended green, so
 * nothing broke, but the deploy had not waited to find out. The working
 * agreement asks a session to check first; this script makes the workflow
 * check for itself, so the rule holds whoever starts the run.
 *
 * ## What it reads
 *
 * The runs of `ci.yml` for this exact commit, started by a push to `main`.
 * A pull request's run of the same commit does not count: it tested the
 * branch, not what `main` became.
 *
 * Since 2026-12-30 a push run may cover only the jobs for what that merge
 * changed, not every job (the owner's decision; `ci.yml` and
 * docs/runbooks/required-checks.md). A green run of that kind counts as
 * green here, and it means what green meant before: every job is green
 * back to the last run that ran everything. That holds because `ci.yml`
 * gives a merge the short run only when the push run on the commit before
 * it finished green (scripts/ci-previous-run-green.sh); after a run that
 * failed, was cancelled or was still going, the next merge runs every job.
 * So a job an earlier merge broke cannot be hidden by a later merge that
 * skipped it, and reading this one commit's run is still enough.
 *
 * The nightly full run of `ci.yml`, and one started by hand, are not push
 * runs, so that read leaves them out: the request asks for `event=push`, and
 * the answer is filtered to push runs again below.
 *
 * ## The full runs are read too, on their own
 *
 * A push run that is green cannot see one thing: a file a test reads that no
 * path filter names. Only a run of every job finds that, and `ci.yml` has
 * one each night (and one whenever someone presses Run workflow on `main`).
 * So before the push run is read, the newest full run of `ci.yml` on `main`
 * that reached a verdict is read as well, whatever commit it ran on:
 *
 * - it succeeded: go on to the push run.
 * - it failed (`failure`, `timed_out`, `startup_failure`): refuse. Something
 *   on `main` fails when every job runs, and a later merge's short run does
 *   not show whether that was fixed. Fix `main`, then press Run workflow on
 *   `ci.yml` on `main` and wait for it to finish green; that green full run
 *   is newer than the failed one and clears this.
 * - it reached no verdict (still going, cancelled, skipped): it is stepped
 *   over and the one before it decides. A cancelled run says nothing either
 *   way, the same reasoning as the workflow health check's.
 * - there is none yet: go on, and say so. The first deploy after the nightly
 *   run was added comes before the first night.
 *
 * Which events are full runs, and which endings are a pass or a failure,
 * come from the workflow health check (lib/workflow-health-assess.mjs), so
 * the two cannot disagree about what a full run is.
 *
 * ## What each answer means
 *
 * - green: the newest such run finished with `success`. Deploy.
 * - wait: the run is still going, or GitHub has not listed it yet (a run
 *   appears a few seconds after the push). Ask again every POLL_SECONDS, for
 *   at most WAIT_MINUTES; `CI` on `main` takes about ten minutes, so a deploy
 *   approved straight after a merge waits here and then goes ahead, without
 *   the owner having to start and approve it a second time.
 * - refuse: the run finished and is not green. `cancelled` means someone, or
 *   GitHub, stopped the run: since 2026-12-30 a newer push to `main` no
 *   longer cancels it (`ci.yml` gives each commit on `main` a group of its
 *   own). The fix is to re-run that CI run, or to start the deploy again when
 *   `main` has moved on, which picks up the new commit. Any other ending
 *   means `main` is red: fix it first.
 *
 * ## Fails closed
 *
 * No token, no repository, no commit, a GitHub error, or an answer in a
 * shape this does not know: the deploy does not go ahead. A blocked deploy
 * costs one more start; an unchecked one is what this exists to stop. It
 * runs before the firewall windows open, so a refusal leaves nothing to
 * undo.
 *
 * ## Usage
 *
 *     GITHUB_TOKEN=... GITHUB_REPOSITORY=owner/repo GITHUB_SHA=<commit> \
 *       node scripts/ci-green-for-commit.mjs
 *
 * The token needs `actions: read`. Exit 0: green. Exit 1: refused (red,
 * cancelled, still not green after the wait, or a missing input). Exit 2:
 * GitHub could not be read.
 */

import './lib/require-new-node.mjs';
import { FAILING_CONCLUSIONS, PASSING_CONCLUSIONS, ruleFor } from './lib/workflow-health-assess.mjs';

const API = 'https://api.github.com';
export const CI_WORKFLOW = 'ci.yml';
/** The events whose runs of `ci.yml` run every job: the health check's own list for this workflow. */
export const FULL_RUN_EVENTS = ruleFor(`.github/workflows/${CI_WORKFLOW}`).fullRunEvents;
/** How to clear a failed full run. */
export const CLEAR_FULL_RUN =
  'Fix main first. Then open the CI workflow, press Run workflow on main (a full run of every job) and wait for it to finish green; after that, start the deploy again.';
/** How long a deploy waits for a `CI` run that is still going. */
export const WAIT_MINUTES = 15;
/** How often it asks again while waiting. */
export const POLL_SECONDS = 30;
/** A request that takes longer than this is abandoned. */
const TIMEOUT_MS = 20_000;

/**
 * How to try again. "Re-run jobs" on a refused deploy run keeps the same
 * commit, so it would be refused for the same reason every time.
 */
export const START_AGAIN =
  'Start a new deploy with the Run workflow button on main (not Re-run jobs, which keeps this same commit): it deploys the newest commit on main and waits for its CI.';

/** When a run was created, as a number; NaN when unknown. */
const createdAt = (run) => Date.parse(run?.created_at ?? '');

/**
 * The newest of the listed runs: the latest `created_at`, and the higher run
 * number when two share it or have none.
 *
 * @param {Array<object>} runs
 * @returns {object|null}
 */
export function newestRun(runs) {
  let newest = null;
  for (const run of runs || []) {
    if (!run) continue;
    if (!newest) {
      newest = run;
      continue;
    }
    const a = createdAt(run);
    const b = createdAt(newest);
    const later = Number.isNaN(a) || Number.isNaN(b) || a === b ? Number(run.run_number || 0) > Number(newest.run_number || 0) : a > b;
    if (later) newest = run;
  }
  return newest;
}

/**
 * What the listed `CI` runs of one commit say about deploying it.
 *
 * Only `completed` with `success` is green. A status this does not know is
 * read as still going (wait), and a conclusion it does not know as not green
 * (refuse): neither can let a deploy through.
 *
 * @param {Array<object>} runs the push runs of `ci.yml` for the commit
 * @returns {{verdict: 'green'|'wait'|'refuse', reason: string, url: string}}
 */
export function decide(runs) {
  const run = newestRun(runs);
  if (!run) return { verdict: 'wait', reason: 'no CI run is listed for this commit yet', url: '' };
  const url = typeof run.html_url === 'string' ? run.html_url : '';
  if (run.status !== 'completed') {
    return { verdict: 'wait', reason: `the CI run is ${run.status || 'in an unknown state'}`, url };
  }
  if (run.conclusion === 'success') return { verdict: 'green', reason: 'the CI run finished green', url };
  if (run.conclusion === 'cancelled') {
    return {
      verdict: 'refuse',
      reason:
        'the CI run on this commit was cancelled. A newer push to main does not cancel it, so someone, or GitHub, stopped it. ' +
        `Re-run that CI run and wait for it to finish green. If main has moved on since, there is no need: ${START_AGAIN}`,
      url,
    };
  }
  return {
    verdict: 'refuse',
    reason: `the CI run on this commit ended "${run.conclusion || 'unknown'}", so main is not green. Fix main first. ${START_AGAIN}`,
    url,
  };
}

/**
 * What the full runs of `ci.yml` on `main` say about deploying: the newest
 * one that reached a verdict decides. A run that is still going, or ended
 * without a verdict (cancelled, skipped and the like), is stepped over. With
 * no decided full run at all the answer is green, and the reason says so.
 *
 * @param {Array<object>} runs the `schedule` and `workflow_dispatch` runs of `ci.yml` on `main`
 * @returns {{verdict: 'green'|'refuse', reason: string, url: string}}
 */
export function decideFullRuns(runs) {
  const decided = (run) => run?.status === 'completed' && (PASSING_CONCLUSIONS.has(run.conclusion) || FAILING_CONCLUSIONS.has(run.conclusion));
  const newest = newestRun((runs || []).filter(decided));
  if (!newest) return { verdict: 'green', reason: 'no full run of CI on main has finished with a result yet, so there is none to hold the deploy back', url: '' };
  const url = typeof newest.html_url === 'string' ? newest.html_url : '';
  if (PASSING_CONCLUSIONS.has(newest.conclusion)) return { verdict: 'green', reason: 'the newest full run of CI on main finished green', url };
  return {
    verdict: 'refuse',
    reason: `the newest full run of CI on main (every job, run nightly or by hand) ended "${newest.conclusion}", and no full run since has been green. A green run on a merge does not clear this, because it skips jobs. ${CLEAR_FULL_RUN}`,
    url,
  };
}

/**
 * Why this cannot run, or null when it can. The commit must be a full
 * 40-character id, so nothing else can be put into the request's address.
 *
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {string|null}
 */
export function missingInputMessage(env = process.env) {
  if (!env.GITHUB_TOKEN) return 'GITHUB_TOKEN is not set, so the CI run cannot be read, and a deploy that cannot check does not go ahead.';
  if (!/^[\w.-]+\/[\w.-]+$/.test(env.GITHUB_REPOSITORY || '')) return 'GITHUB_REPOSITORY is not an owner/name pair, so the CI run cannot be read.';
  if (!/^[0-9a-f]{40}$/.test(env.GITHUB_SHA || '')) return 'GITHUB_SHA is not a full commit id, so the CI run cannot be read.';
  return null;
}

/**
 * The push runs of `ci.yml` on `main` for one commit.
 *
 * @param {{token: string, repository: string, sha: string, fetchImpl?: typeof fetch}} input
 * @returns {Promise<Array<object>>}
 */
export async function listCiRuns({ token, repository, sha, fetchImpl = fetch }) {
  const url = `${API}/repos/${repository}/actions/workflows/${CI_WORKFLOW}/runs?head_sha=${sha}&event=push&branch=main&per_page=20`;
  const response = await fetchImpl(url, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`GitHub answered ${response.status} when the CI runs of this commit were read. The token needs actions: read.`);
  const body = await response.json();
  if (!Array.isArray(body?.workflow_runs)) throw new Error('GitHub answered without a list of workflow runs when the CI runs of this commit were read.');
  // GitHub filters by the commit; hold it to that here too, so a filter it
  // ignored can never let another commit's green run stand in for this one.
  return body.workflow_runs.filter((run) => run?.head_sha === sha && run?.event === 'push' && run?.head_branch === 'main');
}

/**
 * The full runs of `ci.yml` on `main`: one request for each event in
 * FULL_RUN_EVENTS, newest first, whatever commit they ran on. No `status`
 * filter is sent (it has lagged behind a real run before, #1564); the runs
 * are sorted out by `decideFullRuns`.
 *
 * @param {{token: string, repository: string, fetchImpl?: typeof fetch}} input
 * @returns {Promise<Array<object>>}
 */
export async function listFullRuns({ token, repository, fetchImpl = fetch }) {
  const found = [];
  for (const event of FULL_RUN_EVENTS) {
    const url = `${API}/repos/${repository}/actions/workflows/${CI_WORKFLOW}/runs?event=${event}&branch=main&per_page=20`;
    const response = await fetchImpl(url, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`GitHub answered ${response.status} when the full runs of CI on main were read. The token needs actions: read.`);
    const body = await response.json();
    if (!Array.isArray(body?.workflow_runs)) throw new Error('GitHub answered without a list of workflow runs when the full runs of CI on main were read.');
    // Held to the event and the branch again here, as the push runs are.
    found.push(...body.workflow_runs.filter((run) => run?.event === event && run?.head_branch === 'main'));
  }
  return found;
}

/**
 * Ask until the answer is green or refuse, or the wait runs out.
 *
 * The wait is measured on the clock, not by counting polls, so slow answers
 * from GitHub cannot stretch it: no read starts later than `waitMinutes`
 * after the first, and the step's own limit in the workflow covers that plus
 * one read.
 *
 * One failed read is tried again at the next poll; two in a row are thrown,
 * so a GitHub outage stops the deploy and is not waited through as if CI
 * were still going. A failed read with no time left for another is thrown
 * too.
 *
 * @param {{list: () => Promise<Array<object>>, sleep: (ms: number) => Promise<void>, now?: () => number, log?: (line: string) => void, waitMinutes?: number, pollSeconds?: number}} input
 * @returns {Promise<{verdict: 'green'|'refuse', reason: string, url: string}>}
 */
export async function waitForGreen({ list, sleep, now = Date.now, log = () => {}, waitMinutes = WAIT_MINUTES, pollSeconds = POLL_SECONDS }) {
  const pollMs = pollSeconds * 1000;
  const deadline = now() + waitMinutes * 60 * 1000;
  let last = { verdict: 'wait', reason: 'the CI run was not read', url: '' };
  let failedBefore = false;
  for (;;) {
    const timeForAnother = now() + pollMs <= deadline;
    try {
      last = decide(await list());
      failedBefore = false;
    } catch (error) {
      if (failedBefore || !timeForAnother) throw error;
      failedBefore = true;
      log('GitHub could not be read; asking once more.');
    }
    if (last.verdict !== 'wait') return last;
    if (now() + pollMs > deadline) break;
    if (!failedBefore) log(`Waiting: ${last.reason}.`);
    await sleep(pollMs);
  }
  return {
    verdict: 'refuse',
    reason: `after ${waitMinutes} minutes ${last.reason}. Once CI on main has finished green: ${START_AGAIN}`,
    url: last.url,
  };
}

/** @returns {Promise<number>} the exit code */
async function main() {
  const refusal = missingInputMessage();
  if (refusal) {
    console.error(`::error::${refusal}`);
    return 1;
  }
  const { GITHUB_TOKEN: token, GITHUB_REPOSITORY: repository, GITHUB_SHA: sha } = process.env;
  // First the full runs: a red one refuses at once, without waiting for the push run.
  const full = decideFullRuns(await listFullRuns({ token, repository }));
  const fullWhere = full.url ? ` ${full.url}` : '';
  if (full.verdict !== 'green') {
    console.error(`::error::Refusing to deploy: ${full.reason}${fullWhere}`);
    return 1;
  }
  console.log(`Full runs: ${full.reason}.${fullWhere}`);
  console.log(`Reading the CI run on ${sha.slice(0, 8)}, the commit this deploy will put live.`);
  const answer = await waitForGreen({
    list: () => listCiRuns({ token, repository, sha }),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    log: (line) => console.log(line),
  });
  const where = answer.url ? ` ${answer.url}` : '';
  if (answer.verdict === 'green') {
    console.log(`CI is green on this commit: safe to deploy.${where}`);
    return 0;
  }
  console.error(`::error::Refusing to deploy: ${answer.reason}${where}`);
  return 1;
}

// Guarded so the module can be imported without running main().
// import.meta.main is Node's own answer to "is this the file node was started
// with". It holds through a symbolic link and under --preserve-symlinks-main,
// where comparing addresses by hand did not: the script then took itself for
// an imported module, ran nothing and ended with exit 0 (#2355).
if (import.meta.main) {
  main()
    .then((code) => process.exit(code))
    .catch((error) => {
      console.error(`::error::Refusing to deploy: ${error.message}`);
      process.exit(2);
    });
}
