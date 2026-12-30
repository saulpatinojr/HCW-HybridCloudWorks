/**
 * The full runs of `ci.yml` on `main`, for the server deploy's check
 * (../ci-green-for-commit.mjs, whose header says why they are read).
 *
 * A full run is one that runs every job: the nightly run, and one started
 * with the Run workflow button. Which events those are, and which endings
 * are a pass or a failure, come from the workflow health check
 * (workflow-health-assess.mjs), so the two cannot disagree.
 */

import { FAILING_CONCLUSIONS, PASSING_CONCLUSIONS, ruleFor } from './workflow-health-assess.mjs';

const API = 'https://api.github.com';
export const CI_WORKFLOW = 'ci.yml';
/** A request that takes longer than this is abandoned. */
const TIMEOUT_MS = 20_000;
/** The events whose runs of `ci.yml` run every job: the health check's own list for this workflow. */
export const FULL_RUN_EVENTS = ruleFor(`.github/workflows/${CI_WORKFLOW}`).fullRunEvents;
/** How to clear a failed full run. */
export const CLEAR_FULL_RUN =
  'Fix main first. Then open the CI workflow, press Run workflow on main (a full run of every job) and wait for it to finish green; after that, start the deploy again.';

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
