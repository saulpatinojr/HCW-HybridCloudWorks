import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { decide, itemsWithoutLink } from './check-links-hook.mjs';

const HOOK = fileURLToPath(new URL('./check-links-hook.mjs', import.meta.url));
const run = (input) => spawnSync(process.execPath, [HOOK], { input, encoding: 'utf8' });

test('an item with no link is found under each kind of title', () => {
  for (const title of ['## Next steps', '**Your next steps**', 'Waiting on you:', '### Your steps']) {
    assert.deepEqual(itemsWithoutLink(`${title}\n\n- Deploy it.\n- [Merge](https://example.com/1)`), ['Deploy it.'], title);
  }
});

test('a link on a line under the item counts, and so does a plain address', () => {
  assert.deepEqual(itemsWithoutLink('## Next steps\n1. Open the page.\n   - It is [here](https://example.com).\n2. See https://example.com/2'), []);
});

test('a bold numbered step owns the bullets under it', () => {
  const steps = '## Your steps\n**1. Start it.** Open [the page](https://example.com).\n- A run appears.\n\n**2. Approve it.**\n- It ends green.';
  assert.deepEqual(itemsWithoutLink(steps), ['Approve it.**']);
});

test('other lists, code and "nothing to do" are left alone', () => {
  assert.deepEqual(itemsWithoutLink('## Done\n- Merged it.'), []);
  assert.deepEqual(itemsWithoutLink('## Next steps\n- Nothing.\n\n## Done\n- Merged it.'), []);
  assert.deepEqual(itemsWithoutLink('```\n## Next steps\n- Deploy it.\n```'), []);
  assert.deepEqual(itemsWithoutLink(undefined), []);
});

test('a reply is sent back once only', () => {
  const last_assistant_message = '## Next steps\n- Deploy it.';
  assert.equal(decide({ last_assistant_message }).decision, 'block');
  assert.equal(decide({ last_assistant_message, stop_hook_active: true }), null);
});

test('run as the hook: it answers JSON, says nothing when all is well, and never fails on bad input', () => {
  const bad = run(JSON.stringify({ last_assistant_message: '## Next steps\n- Deploy it.' }));
  assert.equal(bad.status, 0);
  assert.match(JSON.parse(bad.stdout).reason, /Deploy it\./);
  const good = run(JSON.stringify({ last_assistant_message: 'All done.' }));
  assert.deepEqual([good.status, good.stdout], [0, '']);
  const broken = run('not json');
  assert.deepEqual([broken.status, broken.stdout], [0, '']);
});

test('the settings file runs it when a session stops', () => {
  const settings = JSON.parse(readFileSync(new URL('../.claude/settings.json', import.meta.url), 'utf8'));
  const commands = settings.hooks.Stop.flatMap(({ hooks }) => hooks.map(({ command }) => command));
  assert.ok(commands.some((command) => command.includes('/scripts/check-links-hook.mjs')));
});
