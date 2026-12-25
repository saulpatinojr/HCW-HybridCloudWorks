/**
 * Tests for the two "Refuse to deploy ..." steps of deploy-functions.yml.
 *
 * Each step runs a guard script and deploys only if the script says it is
 * safe. Exit 0 alone is not proof of that: a script that starts but runs none
 * of its check also ends with 0 (it happened when a script was started
 * through a symbolic link, #2355). So each step also requires the line the
 * script prints after a real check. These tests run the step's own bash with
 * a stand-in for node, and hold the phrase to what the scripts really print.
 */
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';

const read = (path) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8').replace(/\r\n/g, '\n');
const WORKFLOW = read('../.github/workflows/deploy-functions.yml');

/** The phrase both steps look for. */
const PHRASE = 'safe to deploy';

const STEPS = [
  { name: 'Refuse to deploy until CI is green on this commit', script: 'ci-green-for-commit.mjs' },
  { name: 'Refuse to deploy while a Terraform apply is running', script: 'tfc-workspace-busy.mjs' },
];

const indentOf = (line) => line.length - line.trimStart().length;

/** The `run: |` script of the step with this name, dedented; '' if it has none. */
function stepScript(name) {
  const lines = WORKFLOW.split('\n');
  const start = lines.findIndex((l) => l.trim() === `- name: ${name}`);
  if (start < 0) return '';
  const next = lines.findIndex((l, i) => i > start && /^\s*- name: /.test(l));
  const runAt = lines.findIndex((l, i) => i > start && (next < 0 || i < next) && /^\s*run: \|\s*$/.test(l));
  if (runAt < 0) return '';
  const body = [];
  for (const line of lines.slice(runAt + 1)) {
    if (line.trim() && indentOf(line) <= indentOf(lines[runAt])) break;
    body.push(line);
  }
  const indent = Math.min(...body.filter((l) => l.trim()).map(indentOf));
  return body.map((l) => l.slice(indent)).join('\n');
}

// On Windows only a Git Bash (MSYSTEM set) is the bash these steps are written for.
const bashUsable =
  (process.platform !== 'win32' || Boolean(process.env.MSYSTEM)) && spawnSync('bash', ['-c', 'true'], { encoding: 'utf8' }).status === 0;

describe('the phrase the steps look for is what the scripts print after a real check', () => {
  for (const { name, script } of STEPS) {
    it(`${script} prints it on its one passing path, and the step looks for exactly it`, () => {
      const source = read(`./${script}`);
      const printed = source.split('\n').filter((line) => /console\.log\(/.test(line) && line.includes(PHRASE));
      expect(printed).toHaveLength(1);
      // Nothing the script prints when it refuses may carry the phrase.
      expect(source.split('\n').filter((line) => /console\.error\(/.test(line) && line.includes(PHRASE))).toEqual([]);
      const step = stepScript(name);
      expect(step).toContain(`node scripts/${script} | tee `);
      expect(step).toContain(`grep -qF '${PHRASE}' `);
      expect(step).toContain('set -o pipefail');
    });
  }
});

describe.skipIf(!bashUsable)('each step, run with a stand-in for node', { timeout: 30000 }, () => {
  const scratch = mkdtempSync(join(tmpdir(), 'deploy-guard-steps-'));
  const bin = join(scratch, 'bin');
  mkdirSync(bin);
  // The stand-in prints and exits as $SAY and $EXIT tell it.
  writeFileSync(join(bin, 'node'), '#!/usr/bin/env bash\n[ -z "$SAY" ] || echo "$SAY"\nexit "${EXIT:-0}"\n');
  chmodSync(join(bin, 'node'), 0o755);
  afterAll(() => rmSync(scratch, { recursive: true, force: true }));

  /** Run the step as GitHub does with no `shell:`, under `bash -e`. */
  const runStep = (name, env) => {
    const file = join(scratch, `${name.replace(/\W+/g, '-')}.sh`).replace(/\\/g, '/');
    writeFileSync(file, `${stepScript(name)}\n`);
    return spawnSync('bash', ['-e', file], {
      encoding: 'utf8',
      timeout: 20000,
      env: { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH}`, RUNNER_TEMP: scratch, SAY: '', EXIT: '0', ...env },
    });
  };

  for (const { name } of STEPS) {
    describe(name, () => {
      it('passes when the script exits 0 and says it is safe to deploy', () => {
        const got = runStep(name, { SAY: `Checked: ${PHRASE}.` });
        expect(got.status).toBe(0);
        expect(got.stdout).toContain(PHRASE);
      });

      it('refuses when the script exits 0 and prints nothing', () => {
        const got = runStep(name, {});
        expect(got.status).toBe(1);
        expect(got.stdout).toMatch(/^::error::.*checked nothing\. Not deploying\.$/m);
      });

      it('refuses when the script exits 0 and prints something else', () => {
        const got = runStep(name, { SAY: 'hello' });
        expect(got.status).toBe(1);
        expect(got.stdout).toMatch(/^::error::/m);
      });

      it('refuses when the script fails, even if it printed the phrase', () => {
        const got = runStep(name, { SAY: PHRASE, EXIT: '1' });
        expect(got.status).not.toBe(0);
        expect(got.stdout).not.toMatch(/^::error::.*checked nothing/m);
      });
    });
  }
});
