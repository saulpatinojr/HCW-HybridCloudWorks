/**
 * Refuse a Functions deploy until the `CI` workflow is green on the commit
 * being deployed.
 *
 * ## Why (owner instruction 2026-12-25)
 *
 * `deploy-functions.yml` is started by hand and deploys whatever commit
 * `main` pointed at when it was started. On 2026-12-24 two deploys were
 * started seconds after a merge, while the `CI` run on that commit (the tests
 * that run on every push to `main`) was still going. Both ended green, so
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
 * ## What each answer means
 *
 * - green: the newest such run finished with `success`. Deploy.
 * - wait: the run is still going, or GitHub has not listed it yet (a run
 *   appears a few seconds after the push). Ask again every POLL_SECONDS, for
 *   at most WAIT_MINUTES; `CI` on `main` takes about ten minutes, so a deploy
 *   approved straight after a merge waits here and then goes ahead, without
 *   the owner having to start and approve it a second time.
 * - refuse: the run finished and is not green. `cancelled` usually means a
 *   newer push to `main` replaced it (`ci.yml` cancels the older run), so the
 *   fix is to start the deploy again, which picks up the new commit. Any
 *   other ending means `main` is red: fix it first.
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
import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const API = 'https://api.github.com';
export const CI_WORKFLOW = 'ci.yml';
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
        'the CI run on this commit was cancelled. That usually means a newer push to main replaced it. ' +
        `${START_AGAIN} If nothing newer was merged, someone cancelled the CI run: re-run it first.`,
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

/**
 * Whether this file is the script node was started with. The path is
 * resolved first: started through a symbolic link (a shortcut to the file or
 * to a folder above it), the two addresses would differ, main() would not
 * run, and the step would end with exit 0 having checked nothing.
 */
function startedDirectly() {
  if (!process.argv[1]) return false;
  // As started: node keeps a link's own address when it is run with
  // --preserve-symlinks-main, so the unresolved path has to match too.
  if (import.meta.url === pathToFileURL(process.argv[1]).href) return true;
  try {
    return import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href;
  } catch {
    return false;
  }
}

// Guarded so the module can be imported without running main().
if (startedDirectly()) {
  main()
    .then((code) => process.exit(code))
    .catch((error) => {
      console.error(`::error::Refusing to deploy: ${error.message}`);
      process.exit(2);
    });
}
