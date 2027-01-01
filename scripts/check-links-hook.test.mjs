import { expect, test } from 'vitest';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { decide, itemsWithoutLink } from './check-links-hook.mjs';

const HOOK = fileURLToPath(new URL('./check-links-hook.mjs', import.meta.url));
const run = (input) => spawnSync(process.execPath, [HOOK], { input, encoding: 'utf8' });

test('an item with no link is found under each kind of title', () => {
  for (const title of ['## Next steps', '**Your next steps**', 'Waiting on you:', '### Your steps']) {
    expect(itemsWithoutLink(`${title}\n\n- Deploy it.\n- [Merge](https://example.com/1)`)).toEqual(['Deploy it.']);
  }
});

test('a link on a line under the item counts, and so does a plain address', () => {
  expect(itemsWithoutLink('## Next steps\n1. Open the page.\n   - It is [here](https://example.com).\n2. See https://example.com/2')).toEqual([]);
});

test('a bold numbered step owns the bullets under it', () => {
  const steps = '## Your steps\n**1. Start it.** Open [the page](https://example.com).\n- A run appears.\n\n**2. Approve it.**\n- It ends green.';
  expect(itemsWithoutLink(steps)).toEqual(['Approve it.**']);
});

test('other lists, code and "nothing to do" are left alone', () => {
  expect(itemsWithoutLink('## Done\n- Merged it.')).toEqual([]);
  expect(itemsWithoutLink('## Next steps\n- Nothing.\n\n## Done\n- Merged it.')).toEqual([]);
  expect(itemsWithoutLink('```\n## Next steps\n- Deploy it.\n```')).toEqual([]);
  expect(itemsWithoutLink(undefined)).toEqual([]);
});

const PAGE = '[page](https://example.com)';

test.each([
  ['a label under a step does not end the list', `## Next steps\n1. Open ${PAGE}.\n   Expected result:\n2. Deploy it.`],
  ['an item may be indented by up to three spaces', '## Next steps\n   - Deploy it.'],
  ['a plain numbered step after a bold one is its own', `## Next steps\n**1. Open it.** ${PAGE}\n2. Deploy it.`],
  ['a lower heading stays inside the list', '## Next steps\n### Production\n- Deploy it.'],
  ['a bold line under a heading stays inside the list', '## Next steps\n**Production**\n- Deploy it.'],
  ['a paragraph after an empty line is not part of the item', `## Next steps\n- Deploy it.\n\nSee ${PAGE} for what I checked.`],
])('%s', (_, reply) => {
  expect(itemsWithoutLink(reply)).toEqual(['Deploy it.']);
});

test('an indented paragraph after an empty line is part of the item', () => {
  expect(itemsWithoutLink(`## Next steps\n1. Deploy it.\n\n   It is on ${PAGE}.`)).toEqual([]);
});

test('code is passed over whatever the length of its fence', () => {
  expect(itemsWithoutLink('````md\n## Next steps\n```\n- Deploy it.\n````')).toEqual([]);
  expect(itemsWithoutLink('## Next steps\n```\ncode\n```\n- Deploy it.')).toEqual(['Deploy it.']);
});

test('a reply is sent back once only', () => {
  const last_assistant_message = '## Next steps\n- Deploy it.';
  expect(decide({ last_assistant_message }).decision).toBe('block');
  expect(decide({ last_assistant_message, stop_hook_active: true })).toBeNull();
});

test('run as the hook: it answers JSON, says nothing when all is well, and never fails on bad input', () => {
  const bad = run(JSON.stringify({ last_assistant_message: '## Next steps\n- Deploy it.' }));
  expect(bad.status).toBe(0);
  expect(JSON.parse(bad.stdout).reason).toMatch(/Deploy it\./);
  const good = run(JSON.stringify({ last_assistant_message: 'All done.' }));
  expect([good.status, good.stdout]).toEqual([0, '']);
  const broken = run('not json');
  expect([broken.status, broken.stdout]).toEqual([0, '']);
});

test('the settings file runs it when a session stops', () => {
  const settings = JSON.parse(readFileSync(new URL('../.claude/settings.json', import.meta.url), 'utf8'));
  const commands = settings.hooks.Stop.flatMap(({ hooks }) => hooks.map(({ command }) => command));
  expect(commands.some((command) => command.includes('/scripts/check-links-hook.mjs'))).toBe(true);
});
