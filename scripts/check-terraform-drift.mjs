#!/usr/bin/env node
/**
 * The daily drift check: plan `main` against what is really deployed, and say
 * whether the plan holds anything the code does not expect.
 *
 * Drift is a change made by hand (in the Azure portal, with `az`, in the
 * Cloudflare dashboard) that the Terraform code does not know about. Nothing
 * looked for it on a schedule (audit finding INF-02): a plan was only ever
 * made when someone merged a change to `infra/`, so a hand change could sit
 * unseen until the next merge, where it shows up as a surprise in that
 * merge's plan.
 *
 * WHAT IT DOES, in order. Each step is one call to HCP Terraform (the
 * service that holds the Terraform state and runs the plans):
 *
 *   1. Finds the workspace `hcw-azure`.
 *   2. Finds the configuration version of the newest run that came from
 *      `main`. A configuration version is HCP Terraform's copy of the
 *      Terraform files at one commit.
 *   3. Asks for a plan-only run of that configuration version. A plan-only
 *      run (HashiCorp also calls it a speculative plan) works out what an
 *      apply would change and can never apply it.
 *   4. Waits for the plan to finish.
 *   5. Hands the run to the existing checker, `check-tfc-plan.mjs --run`,
 *      which reads the plan and compares it with the changes that are
 *      expected on every plan (`EXPECTED` in assert-expected-plan.mjs) and
 *      the ones a pull request declared (`DECLARED`, same file). It is
 *      started with `--paths-only`, so its report names each change by its
 *      address and the path that changed and prints no value.
 *
 * WHY STEP 2 NAMES A CONFIGURATION VERSION. HashiCorp's page for creating a
 * run says that without one "the run defaults to the workspace's most
 * recently used version", and that a version counts as used "when it is
 * created or used for a run in this workspace"
 * (https://developer.hashicorp.com/terraform/cloud-docs/api-docs/run#create-a-run).
 * A pull request that touches `infra/` creates a version too, so the most
 * recent one can be a pull request's, and a drift check of unmerged code
 * would report that code as drift. So this picks the version itself, and
 * only one that HCP Terraform records as: not speculative, from the branch
 * `main`, and not from a pull request (the `branch` and `is-pull-request`
 * fields of the version's commit information,
 * https://developer.hashicorp.com/terraform/cloud-docs/api-docs/configuration-versions#show-a-configuration-versions-commit-information).
 * When no run in the newest RUNS_WINDOW has such a version, it stops with
 * exit 2. It never falls back to "the latest".
 *
 * IT CANNOT CHANGE ANYTHING DEPLOYED. The run is created with
 * `plan-only: true`, and the answer is checked to say so before anything
 * else happens. HashiCorp: plan-only runs "can proceed at any time and do
 * not block the progress of other runs", and they are one of the two kinds
 * of run that "can ignore workspace locking"
 * (https://developer.hashicorp.com/terraform/cloud-docs/workspaces/run/remote-operations#ordering-and-timing).
 * So a drift check does not hold up a real run that is waiting, and is not
 * held up by one.
 *
 * NOTHING OF THE PLAN IS PRINTED HERE. A plan holds secret values. This
 * script never asks for the plan: it reads the workspace, the list of runs
 * and the run's status, and prints only fixed words plus identifiers it has
 * checked the shape of. The plan is read by the checker alone, and for this
 * check its report holds no value from the plan at all, masked or not: this
 * repository is public, the report is printed every day with nobody starting
 * it, and a hand-changed value Terraform does not mark sensitive (an address
 * in a firewall rule, a DNS record's content) would otherwise be published.
 * The values stay in HCP Terraform, behind its sign-in. An answer HCP
 * Terraform gives to a failed call is never printed either, only its status
 * number.
 *
 * Exit codes, the checker's own:
 *   0  the plan holds only the expected and declared changes: no drift.
 *   1  the plan holds something else, or lacks a change that is expected
 *      on every plan. Either someone changed a resource by hand, or a change
 *      was merged that is not applied yet and was not declared. Only when
 *      the checker's own output names a finding (`verdictOf`).
 *   2  it could not tell: no token, HCP Terraform could not be read, no
 *      configuration version from `main` was found, the plan did not finish
 *      in time, the checker could not read the plan, or the checker stopped
 *      without a verdict. Nothing is judged.
 *
 * Usage: TFC_TOKEN=... node scripts/check-terraform-drift.mjs
 *
 * The token is the one check-tfc-plan.mjs needs: a user or team token that
 * may read the workspace's plans and queue a plan in it.
 */
import './lib/require-new-node.mjs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { PATHS_ONLY_FLAG } from './check-tfc-plan.mjs';
import { FINISHED, indexIncluded } from './lib/tfc-run-select.mjs';

export const API = 'https://app.terraform.io/api/v2';
export const ORGANIZATION = 'hcw';
export const WORKSPACE = 'hcw-azure';
/** The branch whose code is the record of what should be deployed. */
export const MAIN_BRANCH = 'main';
/** How many of the newest runs are read to find one from `main`. 100 is the largest page HCP Terraform gives. */
export const RUNS_WINDOW = 100;
/** How long the plan may take, queueing included, before the check gives up. */
export const WAIT_MS = 20 * 60 * 1000;
/** How long to wait between two looks at the run. */
export const POLL_MS = 15 * 1000;
/** The state a plan-only run ends in when its plan finished. */
export const PLANNED = 'planned_and_finished';
/** States a plan-only run can end in without a finished plan. `policy_soft_failed` is final for a plan-only run only. */
const ENDED_WITHOUT_PLAN = new Set([...FINISHED, 'policy_soft_failed'].filter((status) => status !== PLANNED));

const RUNS_PAGE = `https://app.terraform.io/app/${ORGANIZATION}/workspaces/${WORKSPACE}/runs`;
const CHECKER = fileURLToPath(new URL('./check-tfc-plan.mjs', import.meta.url));

/** The check could not tell. Its message is written here, from fixed words, so it is safe to print. */
export class CouldNotTell extends Error {}

/** Identifiers are printed, and sent back to HCP Terraform, only in the shape HCP Terraform gives them. */
const SHAPES = Object.freeze({
  workspace: /^ws-[A-Za-z0-9]+$/,
  configuration: /^cv-[A-Za-z0-9]+$/,
  run: /^run-[A-Za-z0-9]+$/,
  commit: /^[0-9a-f]{7,64}$/,
  status: /^[a-z_]{1,40}$/,
});

const hasShape = (kind, value) => typeof value === 'string' && SHAPES[kind].test(value);

/** `value` when it has the shape of its kind; otherwise the check stops, saying what was unreadable. */
function shaped(kind, value, what) {
  if (hasShape(kind, value)) return value;
  throw new CouldNotTell(`HCP Terraform's answer held no readable ${what}.`);
}

/**
 * One call to HCP Terraform. Returns the answer's `data`, or the whole
 * answer with `raw` (needed when the call asked for `include=`).
 *
 * A failed call is reported by its status number and its path. The text HCP
 * Terraform sent back is never put in the message.
 */
async function api({ token, fetchImpl }, path, { method = 'GET', body, raw = false } = {}) {
  const request = { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/vnd.api+json' } };
  if (body !== undefined) request.body = JSON.stringify(body);
  const response = await fetchImpl(`${API}${path}`, request).catch(() => null);
  if (!response) throw new CouldNotTell(`HCP Terraform could not be reached (${method} ${path}).`);
  if (!response.ok) {
    throw new CouldNotTell(
      `HCP Terraform answered ${response.status} to ${method} ${path}. A 401, 403 or 404 here usually means ` +
        'TFC_TOKEN is wrong, was revoked, or may not queue a plan in the workspace.'
    );
  }
  const answer = await response
    .text()
    .then((text) => JSON.parse(text))
    .catch(() => null);
  if (!answer || typeof answer !== 'object') throw new CouldNotTell(`HCP Terraform's answer to ${method} ${path} was not JSON.`);
  return raw ? answer : answer.data;
}

/** The resource a relationship points at, read from `included`. Null when the relationship is not there. */
function related(byId, holder, name, type) {
  const ref = holder?.relationships?.[name]?.data;
  if (!ref?.id) return null;
  const found = byId.get(`${type}:${ref.id}`);
  // There, but its target was not sent: the answer is incomplete, and
  // skipping the run would be guessing.
  if (!found) throw new CouldNotTell(`HCP Terraform named a ${name} it did not include, so the runs could not be read.`);
  return found;
}

/** Whether HCP Terraform records this configuration version as a commit on `main` itself, never a pull request's. */
function isFromMain(version, commitInfo) {
  const info = commitInfo?.attributes ?? {};
  return version?.attributes?.speculative === false && info.branch === MAIN_BRANCH && info['is-pull-request'] === false;
}

/** One run's configuration version when it is from `main`, with its commit and the run's date; otherwise null. */
function mainVersionOf(run, byId) {
  const version = related(byId, run, 'configuration-version', 'configuration-versions');
  const commitInfo = version && related(byId, version, 'ingress-attributes', 'ingress-attributes');
  if (!commitInfo || !isFromMain(version, commitInfo)) return null;
  const commit = commitInfo.attributes['commit-sha'];
  if (!hasShape('configuration', version.id) || !hasShape('commit', commit)) return null;
  return { id: version.id, commit, createdAt: String(run?.attributes?.['created-at'] ?? '') };
}

/**
 * The configuration version of the newest run from `main`, out of one page
 * of runs fetched with `include=configuration_version.ingress_attributes`.
 * Null when the page was readable and no run on it is from `main`.
 *
 * @returns {{id: string, commit: string, createdAt: string} | null}
 */
export function mainConfiguration(payload) {
  if (!Array.isArray(payload?.data) || !Array.isArray(payload?.included)) {
    throw new CouldNotTell("HCP Terraform's list of runs came without its runs or without their commit information.");
  }
  const byId = indexIncluded(payload.included);
  const found = payload.data.map((run) => mainVersionOf(run, byId)).filter(Boolean);
  // Newest run first, by the date HCP Terraform gives, not by the order of the page.
  found.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return found[0] ?? null;
}

/** The body that asks for a plan-only run of one configuration version. */
export function planOnlyRequest(workspaceId, configurationId, message) {
  return {
    data: {
      type: 'runs',
      attributes: { 'plan-only': true, message },
      relationships: {
        workspace: { data: { type: 'workspaces', id: workspaceId } },
        'configuration-version': { data: { type: 'configuration-versions', id: configurationId } },
      },
    },
  };
}

/** Asks for the plan-only run and returns its id, after checking the answer says it cannot be applied. */
async function startPlan(io, workspaceId, configurationId) {
  const run = await api(io, '/runs', { method: 'POST', body: planOnlyRequest(workspaceId, configurationId, io.message) });
  const runId = shaped('run', run?.id, 'run id');
  if (run.attributes?.['plan-only'] !== true) {
    throw new CouldNotTell(
      `HCP Terraform created ${runId} but did not mark it plan-only. This check will not go on. ` +
        `Open ${RUNS_PAGE} and discard that run: it is not a drift check and must not be confirmed.`
    );
  }
  return runId;
}

/** Looks at the run until its plan has finished. Stops when it ended another way, or when the time is up. */
async function waitForPlan(io, runId) {
  const deadline = io.now() + io.waitMs;
  for (;;) {
    const run = await api(io, `/runs/${runId}`);
    const status = shaped('status', run?.attributes?.status, 'run status');
    if (status === PLANNED) return;
    if (ENDED_WITHOUT_PLAN.has(status)) {
      throw new CouldNotTell(`The plan-only run ${runId} ended as "${status}" with no finished plan. Its log is at ${RUNS_PAGE}/${runId}.`);
    }
    if (io.now() >= deadline) {
      throw new CouldNotTell(
        `The plan-only run ${runId} was still "${status}" after ${Math.round(io.waitMs / 60000)} minutes. ` +
          `It is left to finish (it cannot apply anything); nothing was judged. ${RUNS_PAGE}/${runId}`
      );
    }
    await io.sleep(io.pollMs);
  }
}

/** Steps 1 to 4 of the header: returns the id of a plan-only run of `main` whose plan has finished. */
export async function planMain(io) {
  const workspace = await api(io, `/organizations/${ORGANIZATION}/workspaces/${WORKSPACE}`);
  const workspaceId = shaped('workspace', workspace?.id, 'workspace id');
  io.log(`workspace : ${ORGANIZATION}/${WORKSPACE}`);

  const runs = await api(io, `/workspaces/${workspaceId}/runs?page%5Bsize%5D=${RUNS_WINDOW}&include=configuration_version.ingress_attributes`, { raw: true });
  const version = mainConfiguration(runs);
  if (!version) {
    throw new CouldNotTell(
      `None of the newest ${RUNS_WINDOW} runs of ${WORKSPACE} came from the branch ${MAIN_BRANCH}, so there is no ` +
        'configuration version this check may plan. It does not fall back to the latest one, which can be a pull request\'s.'
    );
  }
  io.log(`config    : ${version.id}, from ${MAIN_BRANCH} at commit ${version.commit}`);

  const runId = await startPlan(io, workspaceId, version.id);
  // `drift-run : <id>` is read by terraform-drift.yml; keep its shape.
  io.log(`drift-run : ${runId}`);
  io.log('            a plan-only run: it cannot be confirmed or applied');
  await waitForPlan(io, runId);
  return runId;
}

/** What the checker is started with: the run, and the flag that keeps every value of the plan out of its report. */
export function checkerArguments(runId) {
  return [CHECKER, '--run', runId, PATHS_ONLY_FLAG];
}

/**
 * Runs the existing checker on one run. Its output is passed on as it is,
 * the ordinary lines first and then the lines it wrote as errors, which is
 * the order it writes them in; nothing is added to it. The output is also
 * returned, so `verdictOf` can read it.
 *
 * @returns {{status: number | null, output: string}}
 */
function runChecker(runId) {
  const done = spawnSync(process.execPath, checkerArguments(runId), { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 });
  process.stdout.write(done.stdout ?? '');
  process.stderr.write(done.stderr ?? '');
  return { status: done.error ? null : done.status, output: `${done.stdout ?? ''}\n${done.stderr ?? ''}` };
}

/** A line the checker prints only when it has read the plan and found something: `UNEXPECTED  ...` or `MISSING     ...`. */
const FINDING = /^(?:UNEXPECTED|MISSING) {2,}\S/m;

/**
 * The checker's result as this script's exit.
 *
 * 0 is "no drift". 1 is "drift" only when the checker's own output holds a
 * finding. Node also ends with 1 when a program crashes (a file that will
 * not load, an error nobody caught), and a crash is not a finding: taken as
 * one, it would open an issue that says "drift" about a plan nobody read.
 * So exit 1 without a finding, and every other exit, is 2: could not tell.
 */
export function verdictOf({ status, output = '' } = {}) {
  if (status === 0) return 0;
  return status === 1 && FINDING.test(output) ? 1 : 2;
}

/**
 * @param {{env?: NodeJS.ProcessEnv, fetchImpl?: typeof fetch, check?: (runId: string) => {status: number | null, output?: string},
 *   log?: (line: string) => void, fail?: (line: string) => void, now?: () => number,
 *   sleep?: (ms: number) => Promise<void>, waitMs?: number, pollMs?: number}} [given]
 * @returns {Promise<number>} the exit code
 */
export async function main(given = {}) {
  const env = given.env ?? process.env;
  const fail = given.fail ?? console.error;
  if (!env.TFC_TOKEN) {
    fail('TFC_TOKEN is not set, so HCP Terraform was not asked for anything and nothing was judged.');
    return 2;
  }
  const io = {
    token: env.TFC_TOKEN,
    fetchImpl: given.fetchImpl ?? fetch,
    log: given.log ?? console.log,
    now: given.now ?? Date.now,
    sleep: given.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms))),
    waitMs: given.waitMs ?? WAIT_MS,
    pollMs: given.pollMs ?? POLL_MS,
    message: `Daily drift check: a plan-only run of ${MAIN_BRANCH}, started by GitHub Actions run ${/^\d+$/.test(env.GITHUB_RUN_ID ?? '') ? env.GITHUB_RUN_ID : '(by hand)'}`,
  };
  try {
    const runId = await planMain(io);
    io.log('');
    return verdictOf((given.check ?? runChecker)(runId));
  } catch (error) {
    // Only this script's own sentences are printed. Any other error is named
    // by its kind alone, because its text is not ours and is not checked.
    fail(error instanceof CouldNotTell ? `Could not tell: ${error.message}` : `Could not tell: the check stopped on an unexpected ${error?.name ?? 'error'}.`);
    return 2;
  }
}

// import.meta.main is Node's own answer to "is this the file node was started
// with" (see lib/require-new-node.mjs).
if (import.meta.main) {
  process.exitCode = await main();
}
