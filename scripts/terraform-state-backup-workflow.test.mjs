/**
 * terraform-state-backup.yml: which job may do what, and that the state
 * cannot leave the job by another door. The script it runs has its own tests
 * (backup-terraform-state.test.mjs); who may sign in to Azure as its identity
 * is held in oidc-subjects.test.mjs.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parse as parseYaml } from 'yaml';
import { CONTAINER_URL } from './backup-terraform-state.mjs';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (...path) => readFileSync(join(REPO, ...path), 'utf8').replace(/\r\n/g, '\n');
const TEXT = read('.github', 'workflows', 'terraform-state-backup.yml');
const WORKFLOW = parseYaml(TEXT);
const { backup, issue } = WORKFLOW.jobs;

describe('terraform-state-backup.yml', () => {
  it('runs once a day and by hand, never for a pull request or a push', () => {
    expect(WORKFLOW.on).toEqual({ schedule: [{ cron: '53 7 * * *' }], workflow_dispatch: null });
    expect(WORKFLOW.concurrency['cancel-in-progress']).toBe(false);
  });

  it('is switched off until the variable is true, and only main gets the secrets', () => {
    expect(backup.if).toBe("${{ vars.TF_STATE_BACKUP_ENABLED == 'true' && github.ref == 'refs/heads/main' }}");
    expect(backup.environment).toBe('terraform-state-backup');
  });

  it('the job with the secrets can write nothing on GitHub, and the job that writes the issue has none', () => {
    expect(WORKFLOW.permissions).toEqual({});
    expect(backup.permissions).toEqual({ contents: 'read', 'id-token': 'write' });
    expect(issue.permissions).toEqual({ contents: 'read', issues: 'write' });
    expect(JSON.stringify(issue)).not.toMatch(/secrets\./);
    expect(issue.environment).toBeUndefined();
  });

  it('keeps no artifact and no cache, installs no package and pins every action', () => {
    const uses = [...backup.steps, ...issue.steps].flatMap((step) => step.uses ?? []);
    expect(uses.map((use) => use.split('@')[0])).toEqual(['actions/checkout', 'actions/setup-node', 'azure/login', 'actions/checkout', 'actions/setup-node']);
    for (const use of uses) expect(use).toMatch(/@[0-9a-f]{40}$/);
    for (const step of [...backup.steps, ...issue.steps]) expect(step.run ?? '').not.toMatch(/npm |npx |\$\{\{/);
  });

  it('gives the HCP Terraform token to the two steps that need it, and to no other', () => {
    expect(backup.env).toBeUndefined();
    expect(backup.steps.filter((step) => step.env?.TFC_TOKEN).map((step) => step.name)).toEqual(['Is the token set?', 'Copy and verify']);
  });

  it('a failed backup opens the issue and a good one closes it; a skipped one does neither', () => {
    expect(issue.if).toContain("needs.backup.result == 'success' || needs.backup.result == 'failure'");
    const run = issue.steps.at(-1).run;
    expect(run).toContain('--state closed');
    expect(run).toContain('--state open');
  });

  it('writes to the account and container Terraform makes', () => {
    const [, account, container] = /^https:\/\/([a-z0-9]+)\.blob\.core\.windows\.net\/([a-z-]+)$/.exec(CONTAINER_URL);
    expect(account).toBe('stlabhybridprodcus01');
    expect(read('infra', 'lab-hybrid-backups.tf')).toContain('"stlabhybrid${var.environment}${var.region_abbreviation}01"');
    expect(read('infra', 'state-backup.tf')).toContain(`name                  = "${container}"`);
  });

  it('the copies expire after 90 days, versions included, and the rule touches no other container', () => {
    const tf = read('infra', 'state-backup.tf');
    expect(tf).toContain('prefix_match = ["${azurerm_storage_container.terraform_state.name}/"]');
    expect(tf).toContain('delete_after_days_since_modification_greater_than = 90');
    expect(tf).toContain('delete_after_days_since_creation = 90');
  });

  it('the role can add a blob and nothing else', () => {
    const role = JSON.parse(read('infra', 'roles', 'state-backup-writer.json'));
    expect(role.Actions).toEqual([]);
    expect(role.DataActions).toEqual(['Microsoft.Storage/storageAccounts/blobServices/containers/blobs/add/action']);
  });
});
