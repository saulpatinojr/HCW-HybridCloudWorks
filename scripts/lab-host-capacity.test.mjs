/**
 * How many workspaces the lab host holds is one number, kept in three files
 * that cannot read each other. This test holds them together.
 *
 * The number is `coder_max_workspaces` in the lab host's settings
 * (lab-host/ansible/group_vars/all.yml). The host's own set-up refuses to run
 * when that many workspaces, at the template's memory limit each, plus a
 * reserve, do not fit in the host's memory (roles/coder/tasks/main.yml). The
 * site's server reads the same number as the app setting CODER_MAX_WORKSPACES
 * (infra/functionapp.tf), with a default for when it is not set
 * (functions/src/lib/labs/coder-api.js), and uses it for the status card and
 * to refuse a visitor's start when the host is full
 * (functions/src/lib/labs/visitor-host-room.js). If one of the three is changed
 * and the others are not, the site would publish, and enforce, a capacity the
 * host was never checked against.
 *
 * It reads files; it does not read the host. Whether the live host and the
 * live app setting hold these values is not something a test here can see.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (relative) => readFileSync(path.join(repoRoot, relative), 'utf8');

const hostSettings = read('lab-host/ansible/group_vars/all.yml');
const roleDefaults = read('lab-host/ansible/roles/coder/defaults/main.yml');
const roleTasks = read('lab-host/ansible/roles/coder/tasks/main.yml');
const appSettings = read('infra/functionapp.tf');
const coderApi = read('functions/src/lib/labs/coder-api.js');
const template = read('lab-host/coder/templates/hcw-lab/main.tf');

const number = (text, pattern, what) => {
  const found = text.match(pattern);
  expect(found, `${what} was not found`).not.toBeNull();
  return Number(found[1]);
};

const hostMax = number(hostSettings, /^coder_max_workspaces: (\d+)$/m, 'coder_max_workspaces in group_vars/all.yml');

describe('the number of workspaces the lab host holds', () => {
  it('is the same in the host settings, the app setting and the server default', () => {
    expect(hostMax).toBeGreaterThan(0);
    expect(number(appSettings, /"CODER_MAX_WORKSPACES"\s*=\s*"(\d+)"/, 'CODER_MAX_WORKSPACES in infra/functionapp.tf')).toBe(hostMax);
    expect(
      number(coderApi, /^export const DEFAULT_CODER_MAX_WORKSPACES = (\d+);$/m, 'DEFAULT_CODER_MAX_WORKSPACES in coder-api.js')
    ).toBe(hostMax);
  });

  it('is checked by the host set-up against memory, at the memory limit the template really sets', () => {
    const perWorkspace = number(roleDefaults, /^coder_workspace_memory_mib: (\d+)$/m, 'coder_workspace_memory_mib');
    expect(number(template, /^ {2}memory_mib = (\d+)$/m, 'memory_mib in the hcw-lab template')).toBe(perWorkspace);
    expect(roleTasks).toContain(
      "(coder_max_workspaces | int * coder_workspace_memory_mib | int + coder_server_memory_reserve_mib | int) <= ansible_facts['memtotal_mb'] | int"
    );
  });
});
