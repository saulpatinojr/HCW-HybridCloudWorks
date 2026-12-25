/**
 * The states that must block a Functions deploy.
 *
 * The assertion that matters is the direction of the unknown case. A state
 * this does not recognise has to read as BUSY, because the two outcomes are
 * not symmetric: refusing a safe deploy costs one re-dispatch, while allowing
 * a raced one costs the whole app-settings map and is found days later (#454).
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';
import { FINISHED } from './check-tfc-plan.mjs';
import {
  WORKSPACE,
  describeBusy,
  firstBusyRun,
  isBusy,
  missingTokenMessage,
} from './tfc-workspace-busy.mjs';

/** One HCP Terraform run record, in the shape the API lists them. */
const run = (id, status) => ({ id, attributes: { status } });

describe('isBusy', () => {
  it('treats every running and parked state as busy', () => {
    // The three #454 names plus the queue states either side of them.
    for (const status of [
      'planning',
      'planned',
      'applying',
      'apply_queued',
      'plan_queued',
      'cost_estimating',
      'confirmed',
      'policy_checked',
    ]) {
      expect(isBusy(status), status).toBe(true);
    }
  });

  it('treats every finished state as free, and takes that list from one place', () => {
    for (const status of FINISHED) expect(isBusy(status), status).toBe(false);
    // Not a restatement of the set: proof it is the SAME set. A second copy
    // here would drift from check-tfc-plan.mjs exactly as two copies always do.
    expect(FINISHED.has('applied')).toBe(true);
  });

  it('treats an unrecognised state as busy, so a new run state cannot open the race', () => {
    // HashiCorp adds states; the repository does not learn about them on the
    // day. Refusing is the recoverable direction.
    expect(isBusy('some_state_hashicorp_added_later')).toBe(true);
  });

  it('treats a missing or empty status as busy rather than as absent', () => {
    expect(isBusy(undefined)).toBe(true);
    expect(isBusy('')).toBe(true);
  });
});

describe('firstBusyRun', () => {
  it('finds nothing when every run is over', () => {
    expect(firstBusyRun([run('run-a', 'applied'), run('run-b', 'discarded')])).toBeNull();
  });

  it('finds a queued run sitting behind a finished newest one', () => {
    // The case the newest-run-only reading gets wrong: the top entry is
    // settled and a queued apply is right behind it.
    const busy = firstBusyRun([run('run-new', 'applied'), run('run-queued', 'apply_queued')]);
    expect(busy).toEqual({ id: 'run-queued', status: 'apply_queued' });
  });

  it('is empty-safe', () => {
    expect(firstBusyRun([])).toBeNull();
    expect(firstBusyRun(undefined)).toBeNull();
  });

  it('treats a run carrying no status as busy, agreeing with isBusy', () => {
    // The first draft skipped these, calling them malformed data rather than a
    // running apply. That contradicted isBusy('') and pointed the wrong way: a
    // run object that exists is a run that exists, and reading an unparseable
    // one as settled is the direction that loses the settings map.
    expect(firstBusyRun([{ id: 'run-x', attributes: {} }])).toEqual({
      id: 'run-x',
      status: 'unknown',
    });
  });

  it('reports a run with neither id nor status rather than waving it through', () => {
    expect(firstBusyRun([{}])).toEqual({ id: '(unidentified run)', status: 'unknown' });
  });

  it('steps over a null entry in the list', () => {
    // A hole in the array is absent data, not a run — distinct from a run
    // object whose status is missing.
    expect(firstBusyRun([null, run('run-ok', 'applied')])).toBeNull();
  });
});

describe('describeBusy', () => {
  it('names the run, the workspace and what to do', () => {
    const message = describeBusy({ id: 'run-Xyz', status: 'applying' });
    expect(message).toContain('run-Xyz');
    expect(message).toContain('applying');
    expect(message).toContain(WORKSPACE);
    expect(message).toContain('#454');
    // An operator reading this in a failed job needs the runs page, not a
    // description of the failure mode alone.
    expect(message).toContain('https://app.terraform.io/app/hcw/workspaces/hcw-azure/runs');
  });
});

describe('missingTokenMessage (PLAT-3, #963)', () => {
  it('refuses when TFC_TOKEN is absent, naming the secret and where to seed it', () => {
    // The old behaviour passed with a note. From the outside a deploy log
    // then read the same whether the token was missing or the workspace was
    // idle, which the 2026-10-06 estate review called "silently off".
    const refusal = missingTokenMessage({});
    expect(refusal).toContain('TFC_TOKEN is not set');
    expect(refusal).toContain(WORKSPACE);
    expect(refusal).toContain('does not proceed');
    expect(refusal).toContain('repository secret');
  });

  it('treats an empty TFC_TOKEN as absent', () => {
    expect(missingTokenMessage({ TFC_TOKEN: '' })).not.toBeNull();
  });

  it('is silent when TFC_TOKEN is set, so an armed guard goes on to read the workspace', () => {
    expect(missingTokenMessage({ TFC_TOKEN: 'user-token' })).toBeNull();
  });
});

describe('the script, started as the deploy starts it', () => {
  const SCRIPT = fileURLToPath(new URL('./tfc-workspace-busy.mjs', import.meta.url));
  // No TFC_TOKEN: the script must stop at its first check, before any request.
  const start = (path, flags = []) => spawnSync(process.execPath, [...flags, path], { env: { PATH: process.env.PATH }, encoding: 'utf8', timeout: 20_000 });

  it('refuses with exit 1 when it has no token', () => {
    const result = start(SCRIPT);
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/^::error::TFC_TOKEN is not set/);
  });

  it('still runs, and still refuses, when started through a symbolic link to its folder', () => {
    // Started through a link, the script once took itself for an imported
    // module, ran nothing and ended with exit 0, which the deploy reads as
    // "no apply is running".
    const folder = mkdtempSync(join(tmpdir(), 'tfc-busy-link-'));
    try {
      const link = join(folder, 'scripts');
      // 'junction' is the kind of link Windows lets anyone make; elsewhere the word is ignored.
      symlinkSync(dirname(SCRIPT), link, 'junction');
      // The second start keeps the link's own address, which the resolved path alone would miss.
      for (const flags of [[], ['--preserve-symlinks-main']]) {
        const result = start(join(link, 'tfc-workspace-busy.mjs'), flags);
        expect(result.status).toBe(1);
        expect(result.stderr).toMatch(/^::error::TFC_TOKEN is not set/);
      }
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});
