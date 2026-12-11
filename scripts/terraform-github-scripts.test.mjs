/**
 * scripts/terraform-github.sh and scripts/terraform-state-copy.sh, run for
 * real against a stand-in `terraform` (ADR 0048, #2171).
 *
 * The stand-in keeps two states on disk: "cloud" (HCP Terraform) and "azure"
 * (the state account). Which one a command reaches depends on whether the
 * root holds backend_override.tf, as with real Terraform. It behaves as
 * Terraform 1.17.1's azurerm backend does (backend_state.go, state_push.go):
 * the first time the account is reached with no blob, an empty state with a
 * random lineage and serial 1 is written; `state push` overwrites an empty
 * state whatever its lineage, refuses another lineage or a lower serial
 * otherwise, and saves the pushed state with its serial raised by one.
 * A stand-in `curl` answers the HCP Terraform workspace lookup.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, chmodSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const SECRET = 'state-secret-do-not-print';

const FAKE_TERRAFORM = `#!/usr/bin/env bash
set -u
root=""
if [[ "\${1:-}" == -chdir=* ]]; then root="\${1#-chdir=}"; shift; fi
which=cloud
[ -f "\${root}/backend_override.tf" ] && which=azure
store="\${FAKE_TF}/\${which}.tfstate"
echo "$which $*" >> "\${FAKE_TF}/calls"
if [ "$which" = azure ] && [ ! -f "$store" ] && [ "$1" != init ]; then
  printf '{"version":4,"lineage":"empty-%s","serial":1,"resources":[],"outputs":{}}' "$RANDOM$RANDOM" > "$store"
fi
case "$1" in
  init) [ -f "\${FAKE_TF}/fail-init" ] && { echo "Error: init failed for \${SECRET_IN_LOG:-x}"; echo "  on main.tf line 3:"; echo "value \${SECRET_IN_LOG:-x}"; exit 1; }; echo "Initializing"; exit 0 ;;
  state)
    case "$2" in
      pull) [ "$which" = azure ] && [ -f "\${FAKE_TF}/fail-pull" ] && { echo "Error: failed to get token for owner@example.com" >&2; echo "raw detail \${SECRET_IN_LOG:-x}" >&2; exit 1; }
            [ -f "$store" ] && cat "$store"; exit 0 ;;
      push)
        new="$3"
        if [ -f "$store" ] && ! jq -e '(.resources | length) == 0 and ((.outputs // {}) | length) == 0' "$store" > /dev/null; then
          ol=$(jq -r .lineage "$store"); nl=$(jq -r .lineage "$new")
          os=$(jq -r .serial "$store"); ns=$(jq -r .serial "$new")
          [ "$ol" = "$nl" ] || { echo "Error: Failed to write state: cannot import state with lineage"; exit 1; }
          [ "$ns" -ge "$os" ] || { echo "Error: Failed to write state: cannot import state with serial"; exit 1; }
        fi
        jq '.serial += 1' "$new" > "$store"; exit 0 ;;
    esac ;;
  plan) [ -f "\${FAKE_TF}/fail-plan" ] && { echo "Error: plan failed"; echo "  # azurerm_thing.x will be updated"; echo "    secret = \\"\${SECRET_IN_LOG:-x}\\""; exit 1; }
        for a in "$@"; do case "$a" in -out=*) echo plan > "\${a#-out=}";; esac; done; echo "Plan: 1 to add"; exit 0 ;;
  show) echo '{"format_version":"1.2","resource_changes":[]}'; exit 0 ;;
  apply) echo "Apply complete! Resources: 1 added"; exit 0 ;;
esac
exit 0
`;

const FAKE_CURL = `#!/usr/bin/env bash
[ -f "\${FAKE_TF}/hcp-down" ] && exit 22
for a in "$@"; do case "$a" in *Bearer*) echo "token on the command line" >&2; exit 99 ;; esac; done
if [ -f "\${FAKE_TF}/unlocked" ]; then echo '{"data":{"attributes":{"locked":false}}}'; else echo '{"data":{"attributes":{"locked":true}}}'; fi
`;

const state = (lineage, serial, { resources = 1, outputs = {} } = {}) =>
  JSON.stringify({
    version: 4,
    terraform_version: '1.15.0',
    lineage,
    serial,
    outputs,
    resources: Array.from({ length: resources }, (_, i) => ({ mode: 'managed', type: 't', name: `n${i}`, instances: [{ attributes: { secret: SECRET } }] })),
  });
const azureState = () => JSON.parse(readFileSync(join(fake, 'azure.tfstate'), 'utf8'));

let work;
let fake;
let bin;

function run(script, args, env = {}) {
  const result = spawnSync('bash', [join(here, script), ...args], {
    cwd: work,
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, FAKE_TF: fake, ...env },
  });
  return { code: result.status, out: `${result.stdout}${result.stderr}` };
}

beforeEach(() => {
  work = mkdtempSync(join(tmpdir(), 'tf-github-'));
  fake = join(work, '.fake');
  bin = join(work, '.bin');
  mkdirSync(fake);
  mkdirSync(bin);
  mkdirSync(join(work, 'infra'));
  mkdirSync(join(work, 'infra-lab'));
  writeFileSync(join(bin, 'terraform'), FAKE_TERRAFORM);
  chmodSync(join(bin, 'terraform'), 0o755);
  writeFileSync(join(bin, 'curl'), FAKE_CURL);
  chmodSync(join(bin, 'curl'), 0o755);
});

afterEach(() => rmSync(work, { recursive: true, force: true }));

const copyEnv = { TF_TOKEN_app_terraform_io: 'x', TF_ARM_CLIENT_ID: 'id', TF_ARM_TENANT_ID: 'tenant' };

describe('terraform-state-copy.sh', () => {
  it('copies a state over the empty one the backend made, checks it, and prints nothing from it', () => {
    writeFileSync(join(fake, 'cloud.tfstate'), state('lin-1', 7, { outputs: { o: { value: SECRET, type: 'string' } } }));
    const dir = join(work, 'tmp-copy');
    const r = run('terraform-state-copy.sh', ['infra', dir], copyEnv);
    expect(r.code, r.out).toBe(0);
    expect(r.out).toContain('lineage lin-1, serial 7, 1 resources, 1 outputs');
    expect(r.out).toContain('only the empty one Terraform makes');
    expect(r.out).toContain('matches HCP Terraform');
    expect(r.out).not.toContain(SECRET);
    expect(azureState()).toMatchObject({ lineage: 'lin-1', serial: 8 });
    expect(existsSync(dir)).toBe(false);
    expect(existsSync(join(work, 'infra', 'backend_override.tf'))).toBe(false);
  });

  it('runs again safely: a state already copied is recognised and not written again', () => {
    writeFileSync(join(fake, 'cloud.tfstate'), state('lin-1', 7));
    expect(run('terraform-state-copy.sh', ['infra', join(work, 'tmp-copy')], copyEnv).code).toBe(0);
    const again = run('terraform-state-copy.sh', ['infra', join(work, 'tmp-copy')], copyEnv);
    expect(again.code, again.out).toBe(0);
    expect(again.out).toMatch(/Already copied/);
    expect(azureState().serial).toBe(8);
    expect(readFileSync(join(fake, 'calls'), 'utf8').match(/push/g)).toHaveLength(1);
  });

  it('refuses an account holding another lineage, and writes nothing', () => {
    writeFileSync(join(fake, 'cloud.tfstate'), state('lin-1', 7));
    writeFileSync(join(fake, 'azure.tfstate'), state('lin-OTHER', 3));
    const r = run('terraform-state-copy.sh', ['infra', join(work, 'tmp-copy')], copyEnv);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/different state/);
    expect(azureState().lineage).toBe('lin-OTHER');
    expect(readFileSync(join(fake, 'calls'), 'utf8')).not.toMatch(/push/);
  });

  it('refuses a different state at the same or a later serial, and writes nothing', () => {
    writeFileSync(join(fake, 'cloud.tfstate'), state('lin-1', 7));
    writeFileSync(join(fake, 'azure.tfstate'), state('lin-1', 7, { resources: 2 }));
    const r = run('terraform-state-copy.sh', ['infra', join(work, 'tmp-copy')], copyEnv);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/not older than HCP Terraform's, with other resources or outputs/);
    expect(readFileSync(join(fake, 'calls'), 'utf8')).not.toMatch(/push/);
    expect(azureState().resources).toHaveLength(2);
  });

  it('refuses to put an older state over a newer one', () => {
    writeFileSync(join(fake, 'cloud.tfstate'), state('lin-1', 5));
    writeFileSync(join(fake, 'azure.tfstate'), state('lin-1', 9, { resources: 2 }));
    const r = run('terraform-state-copy.sh', ['infra', join(work, 'tmp-copy')], copyEnv);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/at serial 9, not older than HCP Terraform's/);
    expect(readFileSync(join(fake, 'calls'), 'utf8')).not.toMatch(/push/);
    expect(azureState().serial).toBe(9);
    expect(r.out).not.toContain(SECRET);
  });

  it('refuses an empty answer, and a state with no resources, from HCP Terraform', () => {
    const r = run('terraform-state-copy.sh', ['infra', join(work, 'tmp-copy')], copyEnv);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/not a state with a lineage/);
    writeFileSync(join(fake, 'cloud.tfstate'), state('lin-1', 2, { resources: 0 }));
    const none = run('terraform-state-copy.sh', ['infra', join(work, 'tmp-copy')], copyEnv);
    expect(none.code).toBe(1);
    expect(none.out).toMatch(/has no managed resources/);
    const dataOnly = JSON.parse(state('lin-1', 2));
    dataOnly.resources[0].mode = 'data';
    writeFileSync(join(fake, 'cloud.tfstate'), JSON.stringify(dataOnly));
    expect(run('terraform-state-copy.sh', ['infra', join(work, 'tmp-copy')], copyEnv).out).toMatch(/has no managed resources/);
    expect(existsSync(join(fake, 'azure.tfstate'))).toBe(false);
  });

  it('refuses while the HCP Terraform workspace is unlocked or cannot be read', () => {
    writeFileSync(join(fake, 'cloud.tfstate'), state('lin-1', 7));
    writeFileSync(join(fake, 'unlocked'), '');
    const unlocked = run('terraform-state-copy.sh', ['infra-lab', join(work, 'tmp-copy')], copyEnv);
    expect(unlocked.code).toBe(1);
    expect(unlocked.out).toMatch(/hcw-lab workspace is not locked/);
    rmSync(join(fake, 'unlocked'));
    writeFileSync(join(fake, 'hcp-down'), '');
    const down = run('terraform-state-copy.sh', ['infra', join(work, 'tmp-copy')], copyEnv);
    expect(down.code).toBe(1);
    expect(down.out).toMatch(/Could not read the hcw-azure workspace/);
    expect(existsSync(join(fake, 'calls'))).toBe(false);
  });

  it('stops before writing when the account cannot be read, and prints only a masked Error: line', () => {
    writeFileSync(join(fake, 'cloud.tfstate'), state('lin-1', 7));
    writeFileSync(join(fake, 'fail-pull'), '');
    const r = run('terraform-state-copy.sh', ['infra', join(work, 'tmp-copy')], { ...copyEnv, SECRET_IN_LOG: SECRET });
    expect(r.code).toBe(1);
    expect(r.out).toContain('Error: failed to get token for <email>');
    expect(r.out).toMatch(/Could not read the infra state/);
    expect(r.out).not.toContain(SECRET);
    expect(readFileSync(join(fake, 'calls'), 'utf8')).not.toMatch(/push/);
  });

  it('names a missing input and an unknown root', () => {
    expect(run('terraform-state-copy.sh', ['infra', join(work, 'x')], { ...copyEnv, TF_TOKEN_app_terraform_io: '' }).out).toMatch(/Missing: TF_TOKEN_app_terraform_io/);
    expect(run('terraform-state-copy.sh', ['prod', join(work, 'x')], copyEnv).code).toBe(2);
  });
});

describe('terraform-github.sh', () => {
  const azureInputs = {
    TF_ARM_CLIENT_ID: 'client',
    TF_ARM_TENANT_ID: 'tenant',
    TF_AZURE_SUBSCRIPTION_APP: 'app',
    TF_AZURE_SUBSCRIPTION_MGMT: 'mgmt',
    TF_AZURE_SUBSCRIPTION_CONN: 'conn',
    TF_AZURE_CLOUDFLARE_API_TOKEN: 'cf-azure',
    TF_AZURE_BUDGET_ALERT_EMAIL: 'budget@example.com',
    TF_AZURE_TFVARS_JSON: '{"cloudflare_zone_id":"zone"}',
    TF_LAB_CLOUDFLARE_API_TOKEN: 'cf-lab',
  };

  it('writes the backend override for each root, with its own state blob', () => {
    expect(run('terraform-github.sh', ['backend', 'infra']).code).toBe(0);
    expect(run('terraform-github.sh', ['backend', 'infra-lab']).code).toBe(0);
    expect(readFileSync(join(work, 'infra', 'backend_override.tf'), 'utf8')).toMatch(/key\s+= "hcw-azure\.tfstate"[\s\S]*use_azuread_auth\s+= true/);
    expect(readFileSync(join(work, 'infra-lab', 'backend_override.tf'), 'utf8')).toContain('"hcw-lab.tfstate"');
    expect(run('terraform-github.sh', ['backend', 'prod']).code).not.toBe(0);
  });

  it("loads one root's inputs and never the other root's token", () => {
    const envFile = join(work, 'github-env');
    writeFileSync(envFile, '');
    const r = run('terraform-github.sh', ['inputs', 'infra'], { ...azureInputs, TF_ARM_CLIENT_ID: 'client\r\n', GITHUB_ENV: envFile });
    expect(r.code, r.out).toBe(0);
    const written = readFileSync(envFile, 'utf8');
    expect(written).toContain('ARM_CLIENT_ID=client\n');
    expect(written).toContain('ARM_USE_OIDC=true');
    expect(written).toContain('ARM_SUBSCRIPTION_ID=app');
    expect(written).toMatch(/TF_VAR_cloudflare_api_token<<EOF_[0-9a-f]+\ncf-azure\n/);
    expect(written).toMatch(/TF_VAR_entra_tenant_id<<EOF_[0-9a-f]+\ntenant\n/);
    expect(written).not.toContain('cf-lab');
    expect(written).not.toContain('cloudflare_origin_secret');
    expect(JSON.parse(readFileSync(join(work, 'infra', 'github.auto.tfvars.json'), 'utf8'))).toEqual({ cloudflare_zone_id: 'zone' });
    expect(r.out).not.toContain('cf-azure');
  });

  it('names every missing input, and refuses inputs that are not a JSON object', () => {
    const envFile = join(work, 'github-env');
    writeFileSync(envFile, '');
    const missing = run('terraform-github.sh', ['inputs', 'infra-lab'], { GITHUB_ENV: envFile, TF_ARM_CLIENT_ID: 'c' });
    expect(missing.code).toBe(1);
    expect(missing.out).toContain('TF_ARM_TENANT_ID TF_LAB_HOSTINGER_API_TOKEN TF_LAB_CLOUDFLARE_API_TOKEN');
    const badJson = run('terraform-github.sh', ['inputs', 'infra'], { ...azureInputs, TF_AZURE_TFVARS_JSON: '[1]', GITHUB_ENV: envFile });
    expect(badJson.code).toBe(1);
    expect(badJson.out).toMatch(/not a JSON object/);
    const override = run('terraform-github.sh', ['inputs', 'infra'], {
      ...azureInputs,
      TF_AZURE_TFVARS_JSON: '{"cloudflare_zone_id":"zone","cloudflare_api_token":"other","subscription_app":"x"}',
      GITHUB_ENV: envFile,
    });
    expect(override.code).toBe(1);
    expect(override.out).toMatch(/sets cloudflare_api_token subscription_app, which must come from its secret/);
    expect(existsSync(join(work, 'infra', 'github.auto.tfvars.json'))).toBe(false);
    expect(readFileSync(envFile, 'utf8')).toBe('');
  });

  it('refuses to plan a root whose state has not been copied in, even with the empty state the backend made', () => {
    const r = run('terraform-github.sh', ['plan', 'infra', join(work, 'tmp-plan')]);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/holds no state for infra/);
    expect(azureState().resources).toEqual([]);
    expect(readFileSync(join(fake, 'calls'), 'utf8')).not.toMatch(/ plan /);
  });

  it('masks ids and email addresses in the Error: lines it prints', () => {
    const log = join(work, 'log');
    writeFileSync(log, 'Error: deleting /subscriptions/00000000-0000-0000-0000-000000000001/x for owner@example.com\n  on main.tf line 3:\nsecret line\n');
    const r = run('terraform-github.sh', ['errors', log]);
    expect(r.out).toContain('Error: deleting /subscriptions/<guid>/x for <email>');
    expect(r.out).toContain('on main.tf line 3');
    expect(r.out).not.toContain('secret line');
  });

  it('refuses to plan a state of data sources alone', () => {
    const dataOnly = JSON.parse(state('lin-1', 1));
    dataOnly.resources[0].mode = 'data';
    writeFileSync(join(fake, 'azure.tfstate'), JSON.stringify(dataOnly));
    const r = run('terraform-github.sh', ['plan', 'infra', join(work, 'tmp-plan')]);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/holds no state for infra/);
  });

  it('refuses to plan when the state cannot be read, rather than calling it empty', () => {
    writeFileSync(join(fake, 'azure.tfstate'), state('lin-1', 1));
    writeFileSync(join(fake, 'fail-pull'), '');
    const r = run('terraform-github.sh', ['plan', 'infra', join(work, 'tmp-plan')], { SECRET_IN_LOG: SECRET });
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/Could not read the infra state/);
    expect(r.out).not.toMatch(/holds no state/);
    expect(r.out).not.toContain(SECRET);
    expect(readFileSync(join(fake, 'calls'), 'utf8')).not.toMatch(/ plan /);
  });

  it('plans to the folder given and prints only Error: lines when Terraform fails', () => {
    writeFileSync(join(fake, 'azure.tfstate'), state('lin-1', 1));
    const dir = join(work, 'tmp-plan');
    const ok = run('terraform-github.sh', ['plan', 'infra', dir]);
    expect(ok.code, ok.out).toBe(0);
    expect(JSON.parse(readFileSync(join(dir, 'plan.json'), 'utf8')).format_version).toBe('1.2');
    writeFileSync(join(fake, 'fail-plan'), '');
    const failed = run('terraform-github.sh', ['plan', 'infra', join(work, 'tmp-plan-2')], { SECRET_IN_LOG: SECRET });
    expect(failed.code).toBe(1);
    expect(failed.out).toContain('Error: plan failed');
    expect(failed.out).not.toContain(SECRET);
    expect(failed.out).not.toContain('will be updated');
  });

  it('applies quietly, printing only the summary line', () => {
    const dir = join(work, 'tmp-plan');
    writeFileSync(join(fake, 'azure.tfstate'), state('lin-1', 1));
    run('terraform-github.sh', ['plan', 'infra', dir]);
    const r = run('terraform-github.sh', ['apply', 'infra', dir]);
    expect(r.code).toBe(0);
    expect(r.out.trim()).toBe('Apply complete! Resources: 1 added');
  });
});

describe('the two workflows', () => {
  const read = (name) => readFileSync(join(here, '..', '.github', 'workflows', name), 'utf8');

  it('reach the terraform environments only through workflow_dispatch on main', () => {
    for (const name of ['terraform-github.yml', 'terraform-state-copy.yml']) {
      const text = read(name);
      expect(text, name).toMatch(/^on:\n {2}workflow_dispatch:/m);
      expect(text, name).not.toMatch(/pull_request|workflow_run|push:|schedule:/);
      expect(text, name).toContain("github.ref == 'refs/heads/main'");
    }
  });

  it('are the only workflows that name a terraform environment', () => {
    const dir = join(here, '..', '.github', 'workflows');
    const users = readdirSync(dir)
      .filter((f) => /\.ya?ml$/.test(f))
      .filter((f) => /environment:\s*(name:\s*)?['"]?terraform-(plan|apply)\b/.test(readFileSync(join(dir, f), 'utf8')));
    expect(users.sort()).toEqual(['terraform-github.yml', 'terraform-state-copy.yml']);
  });

  it('stay switched off until TF_GITHUB_ENABLED, on the apply as well as the plan, and the copy asks for COPY', () => {
    const conditions = read('terraform-github.yml').match(/^ {4}if: .*$/gm);
    expect(conditions).toHaveLength(2);
    for (const line of conditions) expect(line).toContain("vars.TF_GITHUB_ENABLED == 'true'");
    expect(read('terraform-state-copy.yml')).toContain("inputs.confirm == 'COPY'");
  });

  it('upload no artifact and cache nothing', () => {
    for (const name of ['terraform-github.yml', 'terraform-state-copy.yml']) {
      expect(read(name), name).not.toMatch(/upload-artifact|actions\/cache/);
    }
  });
});
