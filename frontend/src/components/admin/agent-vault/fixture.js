/** Made-up answers of the Agent vault's routes, for the page's tests and the colour scan. */

export const NOTE = Object.freeze({
  path: 'From Owner/Priorities.md',
  properties: { type: 'direction' },
  body: '# This week\n\nFinish the **example** first.',
  version: 'v1',
});

const hoursAgo = (hours) => new Date(Date.now() - hours * 3600 * 1000).toISOString();

export const CONTROL = Object.freeze({
  writesOn: true,
  switchesKnown: true,
  startedAt: hoursAgo(30),
  agents: [
    { agent: 'Koda', paused: false, writes: true },
    { agent: 'Claude', paused: true, writes: true },
  ],
  recent: [
    {
      at: hoursAgo(1),
      agent: 'Koda',
      outcome: 'sent',
      tool: 'vault_write_note',
      path: 'Koda/Now.md',
    },
    {
      at: hoursAgo(2),
      agent: 'Claude',
      outcome: 'refused',
      tool: 'vault_write_note',
      path: 'Koda/Logs/a-long-made-up-note-name-with-no-spaces-in-it.md',
      reason: 'Claude may read this note but not change it.',
    },
    { at: hoursAgo(3), agent: 'Site', outcome: 'switched', target: 'Claude', paused: true },
  ],
});

export const VAULT = Object.freeze({
  ok: true,
  control: CONTROL,
  notesError: null,
  now: [
    {
      agent: 'Koda',
      note: {
        path: 'Koda/Now.md',
        properties: { agent: 'Koda' },
        body: '**Working on:** an example article\n\n- one\n- two\n\n[A link](https://example.com)',
        version: 'k1',
      },
    },
    { agent: 'Claude', note: null },
  ],
  paths: ['Home.md', 'Koda/Now.md', 'Claude/Logs/First.md', 'Decisions/One.md', NOTE.path],
  changed: [
    { path: 'Koda/Now.md', modified: hoursAgo(1) },
    { path: 'Decisions/One.md', modified: hoursAgo(26) },
  ],
});
