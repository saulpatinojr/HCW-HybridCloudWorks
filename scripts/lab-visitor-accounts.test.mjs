/**
 * The two Coder accounts that own visitors' lab workspaces (ADR 0065) are
 * named in three places that never read each other: the site, which uses their
 * tokens (functions/src/lib/labs/visitor-model.js), the workspace template,
 * which starts their workspaces differently, and the lab host's coder role,
 * whose Caddy rules take over their addresses. A name that differed in one
 * would open a visitor's workspace to nobody, or leave an address without the
 * rules, so this holds the three together.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (relative) => readFileSync(path.join(repoRoot, relative), 'utf8');
const ACCOUNTS = ['hcw-visitor-1', 'hcw-visitor-2'];

describe('the visitor accounts', () => {
  it('are the same two in the workspace template and in the lab host’s role', () => {
    const template = /visitor_accounts = \[([^\]]*)\]/.exec(read('lab-host/coder/templates/hcw-lab/main.tf'));
    expect([...template[1].matchAll(/"([^"]+)"/g)].map(([, name]) => name)).toEqual(ACCOUNTS);
    const role = /^coder_visitor_account_names:\n((?: {2}- .+\n)+)/m.exec(read('lab-host/ansible/roles/coder/vars/main.yml'));
    expect([...role[1].matchAll(/- (\S+)/g)].map(([, name]) => name)).toEqual(ACCOUNTS);
  });

  it('are the ones the site holds tokens for', () => {
    // The site's list arrives with the server part of ADR 0065. Until then there is none to compare.
    const model = read('functions/src/lib/labs/visitor-model.js');
    if (!model.includes('VISITOR_PLACES')) return;
    expect([...model.matchAll(/account: '([^']+)', tokenSetting/g)].map(([, name]) => name)).toEqual(ACCOUNTS);
  });

  it('are named to the lab host since the owner made them, and by default to no host', () => {
    expect(read('lab-host/ansible/roles/coder/defaults/main.yml')).toMatch(/^coder_visitor_accounts: \[\]$/m);
    const host = /^coder_visitor_accounts:\n((?: {2}- .+\n)+)/m.exec(read('lab-host/ansible/group_vars/all.yml'));
    expect([...host[1].matchAll(/- (\S+)/g)].map(([, name]) => name)).toEqual(ACCOUNTS);
  });
});
