import { describe, it, expect } from 'vitest';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { planChanges, fingerprint, counts, markdown, main } from './terraform-plan-fingerprint.mjs';

const change = (address, actions, extra = {}) => ({ address, change: { actions, before: { secret: 'v1' }, after: { secret: 'v2' } }, ...extra });
const plan = (...resource_changes) => ({ format_version: '1.2', resource_changes });

describe('which changes a plan makes', () => {
  it('lists changes sorted by address and leaves out no-ops and reads', () => {
    const changes = planChanges(plan(
      change('b.two', ['update']),
      change('a.one', ['create']),
      change('c.three', ['no-op']),
      change('data.d.four', ['read']),
    ));
    expect(changes).toEqual([
      { address: 'a.one', actions: ['create'] },
      { address: 'b.two', actions: ['update'], attributes: ['secret'] },
    ]);
  });

  it('keeps an import, a forget and an output change, which change nothing else', () => {
    const changes = planChanges({
      format_version: '1.2',
      resource_changes: [
        change('a.imported', ['no-op'], { change: { actions: ['no-op'], importing: { id: 'x' } } }),
        change('a.removed', ['forget']),
      ],
      output_changes: { site_url: { actions: ['update'] }, same: { actions: ['no-op'] } },
    });
    expect(changes).toEqual([
      { address: 'a.imported', actions: ['no-op'], imported: true },
      { address: 'a.removed', actions: ['forget'] },
      { address: 'output.site_url', actions: ['update'] },
    ]);
    expect(counts(changes).other).toBe(3);
  });

  it('keeps a moved resource and its old address', () => {
    expect(planChanges(plan(change('a.new', ['no-op'], { previous_address: 'a.old' })))).toEqual([
      { address: 'a.new', actions: ['no-op'], from: 'a.old' },
    ]);
    expect(planChanges(plan(change('a.new', ['update'], { previous_address: 'a.old' })))).toEqual([
      { address: 'a.new', actions: ['update'], from: 'a.old', attributes: ['secret'] },
    ]);
  });

  it('refuses what it cannot judge, rather than calling it equal', () => {
    expect(() => planChanges(null)).toThrow(/not a JSON object/);
    expect(() => planChanges({ resource_changes: [] })).toThrow(/format_version/);
    expect(() => planChanges(plan({ change: { actions: ['create'] } }))).toThrow(/no address/);
    expect(() => planChanges(plan({ address: 'a.b', change: {} }))).toThrow(/no action list/);
    expect(() => planChanges(plan(change('a.b', ['destroy'])))).toThrow(/does not know: destroy/);
    expect(() => planChanges({ format_version: '1.2', output_changes: [] })).toThrow(/output_changes/);
  });

  it('treats a plan with no resource_changes as no changes', () => {
    expect(planChanges({ format_version: '1.2' })).toEqual([]);
  });
});

describe('the fingerprint', () => {
  it('does not depend on order or values', () => {
    const one = planChanges(plan(change('a.one', ['create']), change('b.two', ['update'])));
    const two = planChanges(plan(
      { address: 'b.two', change: { actions: ['update'], after: { secret: 'other' } } },
      { address: 'a.one', change: { actions: ['create'], after: { secret: 'other' } } },
    ));
    expect(fingerprint(one)).toBe(fingerprint(two));
  });

  it('changes when an address, an action or a move changes', () => {
    const base = fingerprint(planChanges(plan(change('a.one', ['update']))));
    expect(fingerprint(planChanges(plan(change('a.two', ['update']))))).not.toBe(base);
    expect(fingerprint(planChanges(plan(change('a.one', ['delete', 'create']))))).not.toBe(base);
    expect(fingerprint(planChanges(plan(change('a.one', ['update'], { previous_address: 'a.zero' }))))).not.toBe(base);
    expect(fingerprint(planChanges(plan(change('a.one', ['update']), change('b.one', ['create']))))).not.toBe(base);
  });

  it('changes when an update touches other attributes, but not when only their values differ', () => {
    const update = (before, after, after_unknown = {}) =>
      fingerprint(planChanges(plan({ address: 'a.one', change: { actions: ['update'], before, after, after_unknown } })));
    const base = update({ tags: { a: '1' }, name: 'x' }, { tags: { a: '2' }, name: 'x' });
    expect(update({ tags: { a: '3' }, name: 'x' }, { tags: { a: '4' }, name: 'x' })).toBe(base);
    expect(update({ tags: { a: '1' }, name: 'x' }, { tags: { a: '1' }, name: 'y' })).not.toBe(base);
    expect(update({ tags: { a: '1' }, name: 'x' }, { tags: { a: '2' }, name: 'x' }, { name: true })).not.toBe(base);
  });

  it('changes with the id an import adopts, and never prints it', () => {
    const imp = (id) => planChanges(plan({ address: 'a.one', change: { actions: ['no-op'], importing: { id } } }));
    expect(fingerprint(imp('/subscriptions/x/one'))).not.toBe(fingerprint(imp('/subscriptions/x/two')));
    expect(fingerprint(imp('/subscriptions/x/one'))).toBe(fingerprint(imp('/subscriptions/x/one')));
    expect(JSON.stringify(imp('/subscriptions/x/one'))).not.toContain('subscriptions');
    expect(markdown(imp('/subscriptions/x/one'))).not.toContain('subscriptions');
  });

  it('sorts the same way whatever the locale', () => {
    const changes = planChanges(plan(change('b.x', ['create']), change('B.x', ['create']), change('a.x', ['create'])));
    expect(changes.map((c) => c.address)).toEqual(['B.x', 'a.x', 'b.x']);
  });
});

describe('the summary', () => {
  it('counts replacements apart from adds and destroys', () => {
    const changes = planChanges(plan(
      change('a', ['create']), change('b', ['update']), change('c', ['delete']),
      change('d', ['delete', 'create']), change('e', ['create', 'delete']),
    ));
    expect(counts(changes)).toEqual({ create: 1, update: 1, delete: 1, replace: 2, other: 0 });
  });

  it('prints addresses and actions and never a value', () => {
    const text = markdown(planChanges(plan(change('azurerm_key_vault.kv', ['delete', 'create']))));
    expect(text).toContain('| `azurerm_key_vault.kv` | delete then create |');
    expect(text).not.toMatch(/v1|v2|secret/);
  });

  it('masks ids and email addresses held in an address, and names changed attributes', () => {
    const text = markdown(planChanges(plan(
      change('azurerm_role_assignment.admin["00000000-0000-0000-0000-000000000001"]', ['create']),
      change('azuread_user.u["someone@example.com"]', ['update']),
    )));
    expect(text).toContain('azurerm_role_assignment.admin["<guid>"]');
    expect(text).toContain('azuread_user.u["<email>"]` (changes secret)');
    expect(text).not.toMatch(/0000-000000000001|example\.com/);
  });

  it('escapes a backslash before the pipe it protects', () => {
    const text = markdown(planChanges(plan(change('a.b["x\\\\|y"]', ['create']))));
    expect(text).toContain('a.b["x\\\\\\\\\\|y"]');
  });

  it('says so when nothing changes', () => {
    expect(markdown([])).toContain('No changes.');
  });
});

describe('the command line', () => {
  const run = (doc, ...args) => {
    const dir = mkdtempSync(join(tmpdir(), 'tf-fingerprint-'));
    const file = join(dir, 'plan.json');
    writeFileSync(file, typeof doc === 'string' ? doc : JSON.stringify(doc));
    const errors = [];
    const logs = [];
    const error = console.error;
    const log = console.log;
    console.error = (m) => errors.push(m);
    console.log = (m) => logs.push(m);
    try {
      return { code: main(['node', 'x', file, ...args]), errors, logs };
    } finally {
      console.error = error;
      console.log = log;
      rmSync(dir, { recursive: true, force: true });
    }
  };
  const approved = plan(change('a.one', ['update']));
  const hash = fingerprint(planChanges(approved));

  it('passes the approved plan and refuses a different one', () => {
    expect(run(approved, '--expect', hash).code).toBe(0);
    const other = run(plan(change('a.one', ['delete'])), '--expect', hash);
    expect(other.code).toBe(1);
    expect(other.errors.join('\n')).toMatch(/Nothing was applied/);
  });

  it('exits 2 on an unreadable plan or a malformed fingerprint, without echoing the file', () => {
    const bad = run('{"secret": "do-not-print"', '--expect', hash);
    expect(bad.code).toBe(2);
    expect(bad.errors.join('\n')).not.toContain('do-not-print');
    expect(run(approved, '--expect', 'abc').code).toBe(2);
    expect(run(approved, '--bogus').code).toBe(2);
  });

  it('prints the fingerprint as JSON by default', () => {
    const out = run(approved);
    expect(out.code).toBe(0);
    expect(JSON.parse(out.logs[0]).fingerprint).toBe(hash);
  });
});
