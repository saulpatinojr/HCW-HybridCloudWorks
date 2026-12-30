/**
 * The plan checker's "paths only" report, which the daily drift check uses.
 *
 * This repository is public, and the drift check prints its report to a
 * public job summary every day with nobody starting it. The checker's
 * masking hides what Terraform marks sensitive, GUIDs and email addresses.
 * It cannot know that an ordinary value someone changed by hand, an address
 * in a firewall rule or a DNS record's content, should stay private. So with
 * `values: "hide"` (the `--paths-only` flag of check-tfc-plan.mjs) an update
 * is named by its address and the path that changed, and no value from the
 * plan is in any line.
 *
 * Two things are held: the values are gone from that report, and the report
 * every other caller gets (tfc-plan-check.yml, the command line) is exactly
 * what it was.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { checkPlan, declarationLines } from './assert-expected-plan.mjs';
import { PATHS_ONLY_FLAG, reportOptions } from './check-tfc-plan.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const FUNCTION_APP = 'azurerm_function_app_flex_consumption.hcw';
// Documentation addresses and names (RFC 5737, RFC 2606): nobody's real ones.
const OLD_ADDRESS = '203.0.113.7/32';
const NEW_ADDRESS = '198.51.100.9/32';
const OLD_HOST = 'origin.example.com';
const NEW_HOST = 'elsewhere.example.net';

/** The known permanent diff, plus two hand changes on the Function App: an allowed address and a host name. */
function driftedPlan() {
  const plan = JSON.parse(readFileSync(join(HERE, 'fixtures', 'plan-permanent-diff.json'), 'utf8'));
  const app = plan.resource_changes.find((c) => c.address === FUNCTION_APP).change;
  Object.assign(app.before, { allowed_address: OLD_ADDRESS, origin_host: OLD_HOST });
  Object.assign(app.after, { allowed_address: NEW_ADDRESS, origin_host: NEW_HOST });
  return plan;
}

/** Every line a caller prints for a result, as one text. */
const reportOf = (result) => [...declarationLines(result), ...result.unexpected, ...result.missing].join('\n');

describe('a plan report with values hidden (the daily drift check)', () => {
  const hidden = checkPlan(driftedPlan(), { declared: [], values: 'hide' });

  it('names each change by its address and the path that changed', () => {
    expect(hidden.ok).toBe(false);
    expect(hidden.unexpected).toEqual([`${FUNCTION_APP}: update allowed_address`, `${FUNCTION_APP}: update origin_host`]);
  });

  it.each([OLD_ADDRESS, NEW_ADDRESS, OLD_HOST, NEW_HOST, '203.0.113', 'example'])('holds no trace of the value %s', (value) => {
    expect(reportOf(hidden)).not.toContain(value);
  });

  it('prints no arrow and no quoted value, so nothing of either side of a change is there', () => {
    expect(reportOf(hidden)).not.toMatch(/->|"/);
  });

  it('judges the plan exactly as the report with values does', () => {
    const printed = checkPlan(driftedPlan(), { declared: [] });
    expect([hidden.ok, hidden.missing, hidden.unexpected.length]).toEqual([printed.ok, printed.missing, printed.unexpected.length]);
  });

  it('still passes a change a pull request declared, matched on its real values', () => {
    const declared = [
      { address: FUNCTION_APP, path: 'allowed_address', before: OLD_ADDRESS, after: NEW_ADDRESS, reason: 'a made-up declaration' },
      { address: FUNCTION_APP, path: 'origin_host', before: OLD_HOST, after: NEW_HOST, reason: 'a made-up declaration' },
    ];
    expect(checkPlan(driftedPlan(), { declared, values: 'hide' }).ok).toBe(true);
    const wrong = [{ ...declared[0], after: '192.0.2.1/32' }, declared[1]];
    expect(checkPlan(driftedPlan(), { declared: wrong, values: 'hide' }).unexpected).toEqual([`${FUNCTION_APP}: update allowed_address`]);
  });

  it('with no drift, says the same as the report with values', () => {
    const plan = JSON.parse(readFileSync(join(HERE, 'fixtures', 'plan-permanent-diff.json'), 'utf8'));
    expect(checkPlan(plan, { declared: [], values: 'hide' })).toEqual(checkPlan(plan, { declared: [] }));
  });
});

describe('the report every other caller gets is unchanged', () => {
  it('prints both values of a change by default, as before', () => {
    expect(checkPlan(driftedPlan(), { declared: [] }).unexpected).toEqual([
      `${FUNCTION_APP}: update allowed_address: "${OLD_ADDRESS}" -> "${NEW_ADDRESS}"`,
      `${FUNCTION_APP}: update origin_host: "${OLD_HOST}" -> "${NEW_HOST}"`,
    ]);
  });

  it('"print" is the default, said out loud', () => {
    expect(checkPlan(driftedPlan(), { declared: [], values: 'print' })).toEqual(checkPlan(driftedPlan(), { declared: [] }));
  });

  it('refuses a word it does not know, so a misspelt option cannot print values by accident', () => {
    expect(() => checkPlan(driftedPlan(), { values: 'hidden' })).toThrow('values must be "print" or "hide"');
  });
});

describe('check-tfc-plan.mjs: who gets which report', () => {
  it('hides values only when --paths-only is passed', () => {
    expect(PATHS_ONLY_FLAG).toBe('--paths-only');
    expect(reportOptions(['node', 'check-tfc-plan.mjs', '--run', 'run-Example00000001', '--paths-only'])).toEqual({ values: 'hide' });
  });

  it.each([
    ['no arguments (the latest run)', []],
    ['a run id', ['--run', 'run-Example00000001']],
    ['a commit', ['--commit', 'a'.repeat(40)]],
    ['a near miss of the flag', ['--paths-only=false', '--pathsonly']],
  ])('prints values for %s, as tfc-plan-check.yml starts it', (_what, args) => {
    expect(reportOptions(['node', 'check-tfc-plan.mjs', ...args])).toEqual({ values: 'print' });
  });

  it('tfc-plan-check.yml never passes the flag', () => {
    const workflow = readFileSync(join(HERE, '..', '.github', 'workflows', 'tfc-plan-check.yml'), 'utf8');
    expect(workflow).not.toContain('paths-only');
  });
});
