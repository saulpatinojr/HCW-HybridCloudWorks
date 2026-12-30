/**
 * The daily drift check (check-terraform-drift.mjs), with a stand-in for
 * HCP Terraform and a stand-in for the plan checker. Nothing here reaches
 * the network or starts another program.
 *
 * What is held:
 *   - the configuration version it plans is the newest one HCP Terraform
 *     records as a commit on `main`, never a pull request's and never
 *     "the latest";
 *   - the run it asks for is plan-only, and it stops when the answer does
 *     not say so;
 *   - it waits by the clock and gives up when the time is over;
 *   - each exit of the checker becomes the right exit here;
 *   - any failure to read HCP Terraform ends with exit 2 and the checker is
 *     never started, so the workflow changes no issue;
 *   - nothing HCP Terraform sent back is printed, and the plan is never
 *     asked for.
 */
import { describe, expect, it } from 'vitest';
import { API, CouldNotTell, PLANNED, RUNS_WINDOW, checkerArguments, main, mainConfiguration, planOnlyRequest, verdictOf } from './check-terraform-drift.mjs';

/** A made-up value placed in every stand-in answer. It must never be printed. */
const CANARY = 'canary-value-that-must-never-be-printed';
const WORKSPACE_ID = 'ws-Example00000001';
const MAIN_COMMIT = 'a'.repeat(40);
const OLD_MAIN_COMMIT = 'b'.repeat(40);

/** One run of the list, with its configuration version and commit information in the shape HCP Terraform includes them. */
function listed(n, createdAt, { branch = 'main', pullRequest = false, speculative = false, commit = MAIN_COMMIT } = {}) {
  return {
    run: {
      id: `run-Listed0000000${n}`,
      type: 'runs',
      attributes: { 'created-at': createdAt, status: 'applied', message: CANARY },
      relationships: { 'configuration-version': { data: { id: `cv-Example0000000${n}`, type: 'configuration-versions' } } },
    },
    included: [
      {
        id: `cv-Example0000000${n}`,
        type: 'configuration-versions',
        attributes: { speculative, status: 'uploaded' },
        relationships: { 'ingress-attributes': { data: { id: `ia-Example0000000${n}`, type: 'ingress-attributes' } } },
      },
      {
        id: `ia-Example0000000${n}`,
        type: 'ingress-attributes',
        attributes: { branch, 'is-pull-request': pullRequest, 'commit-sha': commit, 'commit-message': CANARY },
      },
    ],
  };
}

/** The answer to the runs list for some `listed` entries. */
const runsPage = (...entries) => ({ data: entries.map((e) => e.run), included: entries.flatMap((e) => e.included) });

/** A pull request's run that is newer than both runs from `main`, then the two from `main`, older one last. */
const USUAL_PAGE = runsPage(
  listed(1, '2026-12-30T07:00:00Z', { branch: 'feature/x', pullRequest: true, speculative: true, commit: 'c'.repeat(40) }),
  listed(2, '2026-12-28T10:00:00Z', { commit: OLD_MAIN_COMMIT }),
  listed(3, '2026-12-29T10:00:00Z')
);

const ok = (body) => ({ ok: true, status: 200, text: async () => JSON.stringify(body) });
const refused = (status) => ({ ok: false, status, text: async () => JSON.stringify({ errors: [{ detail: CANARY }] }) });
const drift = (status, planOnly = true) => ({ id: 'run-Drift00000000001', attributes: { status, 'plan-only': planOnly, message: CANARY } });

/**
 * A stand-in HCP Terraform. `statuses` are the states the new run is seen
 * in, one for each look; the last one repeats. `answers` replaces the answer
 * to a call, by `METHOD path-start`.
 */
function standIn({ page = USUAL_PAGE, statuses = [PLANNED], created = drift('pending'), answers = {} } = {}) {
  const calls = [];
  let looks = 0;
  const routes = [
    ['GET /organizations/hcw/workspaces/hcw-azure', () => ok({ data: { id: WORKSPACE_ID, attributes: { note: CANARY } } })],
    [`GET /workspaces/${WORKSPACE_ID}/runs`, () => ok(page)],
    ['POST /runs', () => ok({ data: created })],
    ['GET /runs/run-Drift00000000001', () => ok({ data: drift(statuses[Math.min(looks++, statuses.length - 1)]) })],
  ];
  const fetchImpl = async (url, request) => {
    const path = url.slice(API.length);
    const key = `${request.method} ${path}`;
    calls.push({ key, path, request });
    const override = Object.entries(answers).find(([start]) => key.startsWith(start));
    if (override) return override[1]();
    const route = routes.find(([start]) => key.startsWith(start));
    return route ? route[1]() : refused(404);
  };
  return { fetchImpl, calls };
}

/** What the checker prints when it has read a plan and found something in it. */
const FINDINGS = 'run     : run-Drift00000000001\n\nUNEXPECTED  azurerm_storage_account.site: update network_rules[0].ip_rules[0]\n';
/** What it prints when an expected change is absent and nothing else is wrong. */
const ONLY_MISSING = 'MISSING     azapi_resource_action.function_app_settings: expected to be replaced every apply.\n';

/** Runs the check against a stand-in and returns its exit, what it printed, the calls made and the runs handed to the checker. */
async function check({ checkerExit = 0, checkerPrints = FINDINGS, env = { TFC_TOKEN: 'made-up-token', GITHUB_RUN_ID: '42' }, clockStep = 1000, ...service } = {}) {
  const { fetchImpl, calls } = standIn(service);
  const printed = [];
  const checked = [];
  let clock = 0;
  const exit = await main({
    env,
    fetchImpl,
    log: (line) => printed.push(line),
    fail: (line) => printed.push(line),
    check: (runId) => (checked.push(runId), { status: checkerExit, output: checkerPrints }),
    now: () => clock,
    sleep: async (ms) => void (clock += Math.max(ms, clockStep)),
    waitMs: 60_000,
    pollMs: 15_000,
  });
  return { exit, printed: printed.join('\n'), calls, checked };
}

const posted = (calls) => JSON.parse(calls.find((c) => c.key === 'POST /runs').request.body);

describe('which configuration version is planned', () => {
  it('is the newest run from main, by date, not the first on the page and not a pull request', () => {
    expect(mainConfiguration(USUAL_PAGE)).toEqual({ id: 'cv-Example00000003', commit: MAIN_COMMIT, createdAt: '2026-12-29T10:00:00Z' });
  });

  it.each([
    ['a pull request against main', { pullRequest: true }],
    ['another branch', { branch: 'ci/terraform-drift' }],
    ['a speculative version', { speculative: true }],
    ['a commit that is not a commit id', { commit: 'not a commit; rm -rf' }],
  ])('never picks %s', (_what, shape) => {
    expect(mainConfiguration(runsPage(listed(1, '2026-12-30T07:00:00Z', shape)))).toBeNull();
  });

  it('never takes a missing "is this a pull request" answer for a no', () => {
    const entry = listed(1, '2026-12-30T07:00:00Z');
    delete entry.included[1].attributes['is-pull-request'];
    expect(mainConfiguration(runsPage(entry))).toBeNull();
  });

  it.each([
    ['no list of runs', { included: [] }],
    ['no commit information', { data: [] }],
    ['a version that is named but not included', { data: USUAL_PAGE.data, included: [] }],
  ])('stops on %s, and does not read it as "no run from main"', (_what, payload) => {
    expect(() => mainConfiguration(payload)).toThrow(CouldNotTell);
  });

  it('asks HCP Terraform for the runs with their commit information', async () => {
    const { calls } = await check();
    expect(calls[1].path).toBe(`/workspaces/${WORKSPACE_ID}/runs?page%5Bsize%5D=${RUNS_WINDOW}&include=configuration_version.ingress_attributes`);
  });

  it('ends with exit 2 and creates no run when no run on the page is from main', async () => {
    const got = await check({ page: runsPage(listed(1, '2026-12-30T07:00:00Z', { pullRequest: true })) });
    expect(got.exit).toBe(2);
    expect(got.printed).toContain('does not fall back to the latest one');
    expect(got.calls.map((c) => c.key)).not.toContain('POST /runs');
  });
});

describe('the run it asks for', () => {
  it('is plan-only, names the workspace and main\'s configuration version, and says where it came from', async () => {
    const { calls } = await check();
    expect(posted(calls)).toEqual(planOnlyRequest(WORKSPACE_ID, 'cv-Example00000003', expect.stringContaining('GitHub Actions run 42')));
    expect(posted(calls).data.attributes['plan-only']).toBe(true);
    expect(posted(calls).data.relationships['configuration-version'].data.id).toBe('cv-Example00000003');
  });

  it('sets nothing that could apply, destroy or narrow the plan', () => {
    expect(Object.keys(planOnlyRequest('ws-x', 'cv-x', 'm').data.attributes).sort()).toEqual(['message', 'plan-only']);
  });

  it('stops, names the run and never starts the checker when the answer is not marked plan-only', async () => {
    const got = await check({ created: drift('pending', false) });
    expect(got.exit).toBe(2);
    expect(got.printed).toContain('did not mark it plan-only');
    expect(got.printed).toContain('run-Drift00000000001');
    expect(got.checked).toEqual([]);
  });
});

describe('waiting for the plan', () => {
  it('looks again until the plan has finished, then hands that run to the checker', async () => {
    const got = await check({ statuses: ['pending', 'planning', 'cost_estimating', PLANNED] });
    expect(got.exit).toBe(0);
    expect(got.checked).toEqual(['run-Drift00000000001']);
    expect(got.calls.filter((c) => c.key.startsWith('GET /runs/'))).toHaveLength(4);
  });

  it('gives up by the clock, with exit 2, when the plan is still going after the allowed time', async () => {
    const got = await check({ statuses: ['planning'] });
    expect(got.exit).toBe(2);
    expect(got.printed).toContain('was still "planning" after 1 minutes');
    expect(got.checked).toEqual([]);
    // 60 seconds allowed, 15 between looks: looks at 0, 15, 30, 45 and 60.
    expect(got.calls.filter((c) => c.key.startsWith('GET /runs/'))).toHaveLength(5);
  });

  it('measures the wait on the clock, not by counting looks', async () => {
    const got = await check({ statuses: ['planning'], clockStep: 61_000 });
    expect(got.calls.filter((c) => c.key.startsWith('GET /runs/'))).toHaveLength(2);
  });

  it.each(['errored', 'canceled', 'force_canceled', 'discarded', 'policy_soft_failed'])('ends with exit 2 when the run ended as %s', async (status) => {
    const got = await check({ statuses: ['planning', status] });
    expect(got.exit).toBe(2);
    expect(got.printed).toContain(`ended as "${status}"`);
    expect(got.checked).toEqual([]);
  });
});

describe('what the checker says', () => {
  it.each([
    [0, 0, 'only the expected changes'],
    [1, 1, 'something else in the plan'],
    [2, 2, 'the plan could not be read'],
    [null, 2, 'the checker was stopped before it ended'],
    [137, 2, 'an exit nobody defined'],
  ])('checker exit %s becomes exit %s (%s)', async (checkerExit, exit) => {
    expect(verdictOf({ status: checkerExit, output: FINDINGS })).toBe(exit);
    expect((await check({ checkerExit })).exit).toBe(exit);
  });

  // Node ends with 1 when a program crashes, so exit 1 alone is not a finding.
  it.each([
    ['nothing at all', ''],
    ['a crash while loading', "node:internal/modules/esm/resolve:1\nError [ERR_MODULE_NOT_FOUND]: Cannot find module './lib/plan-report.mjs'\n"],
    ['the word inside a sentence, not a finding line', 'SyntaxError: UNEXPECTED token in MISSING file\n'],
    ['a finding word with nothing after it', 'UNEXPECTED\nMISSING\n'],
  ])('exit 1 with %s is "could not tell" (2), never drift', async (_what, checkerPrints) => {
    expect(verdictOf({ status: 1, output: checkerPrints })).toBe(2);
    expect((await check({ checkerExit: 1, checkerPrints })).exit).toBe(2);
  });

  it.each([
    ['an UNEXPECTED line', FINDINGS],
    ['only MISSING lines', ONLY_MISSING],
  ])('exit 1 with %s is drift (1)', async (_what, checkerPrints) => {
    expect((await check({ checkerExit: 1, checkerPrints })).exit).toBe(1);
  });

  it('a finding line never turns another exit into drift', () => {
    expect(verdictOf({ status: 2, output: FINDINGS })).toBe(2);
    expect(verdictOf({ status: 0, output: FINDINGS })).toBe(0);
    expect(verdictOf()).toBe(2);
  });

  it('starts the checker on that run with the flag that keeps values out of the report', () => {
    expect(checkerArguments('run-Drift00000000001').slice(1)).toEqual(['--run', 'run-Drift00000000001', '--paths-only']);
  });
});

describe('a failure to read HCP Terraform is "could not tell", never a verdict', () => {
  it('ends with exit 2 without one call when the token is not set', async () => {
    const got = await check({ env: {} });
    expect(got.exit).toBe(2);
    expect(got.printed).toContain('TFC_TOKEN is not set');
    expect(got.calls).toEqual([]);
  });

  it.each([
    ['the workspace is refused', 'GET /organizations', () => refused(403)],
    ['the list of runs fails', 'GET /workspaces', () => refused(500)],
    ['the run is not created', 'POST /runs', () => refused(422)],
    ['the run cannot be read back', 'GET /runs/', () => refused(404)],
    ['the network is down', 'GET /organizations', () => Promise.reject(new Error(CANARY))],
    ['the answer is not JSON', 'GET /workspaces', () => ({ ok: true, status: 200, text: async () => `<html>${CANARY}` })],
    ['the answer has no readable id', 'POST /runs', () => ok({ data: { id: `run-x; ${CANARY}`, attributes: { 'plan-only': true } } })],
    ['the status is not a status', 'GET /runs/', () => ok({ data: { attributes: { status: `Planned ${CANARY}` } } })],
  ])('exit 2, the checker never started, when %s', async (_what, start, answer) => {
    const got = await check({ answers: { [start]: answer } });
    expect(got.exit).toBe(2);
    expect(got.printed).toContain('Could not tell');
    expect(got.checked).toEqual([]);
    expect(got.printed).not.toContain(CANARY);
  });
});

describe('nothing HCP Terraform sent back reaches the log', () => {
  it('prints only fixed words and checked identifiers on the way to a verdict', async () => {
    const got = await check({ statuses: ['planning', PLANNED] });
    expect(got.printed).not.toContain(CANARY);
    expect(got.printed).not.toContain('made-up-token');
    expect(got.printed.split('\n')).toEqual([
      'workspace : hcw/hcw-azure',
      `config    : cv-Example00000003, from main at commit ${MAIN_COMMIT}`,
      'drift-run : run-Drift00000000001',
      '            a plan-only run: it cannot be confirmed or applied',
      '',
    ]);
  });

  it('never asks for a plan, its JSON or the state: reading the plan is the checker\'s job', async () => {
    const { calls } = await check({ statuses: ['planning', PLANNED] });
    expect(calls.map((c) => c.key).filter((key) => /plan(?!-only)|json-output|state-version|log/i.test(key))).toEqual([]);
    expect(calls.map((c) => c.request.method)).toEqual(['GET', 'GET', 'POST', 'GET', 'GET']);
  });

  it('sends the token only as the Authorization header', async () => {
    const { calls } = await check();
    for (const call of calls) {
      expect(call.request.headers.Authorization).toBe('Bearer made-up-token');
      expect(`${call.path}${call.request.body ?? ''}`).not.toContain('made-up-token');
    }
  });
});
