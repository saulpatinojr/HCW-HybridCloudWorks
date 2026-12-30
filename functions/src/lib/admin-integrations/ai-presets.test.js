/**
 * The preset and undo routes (ai-presets.js) over the store the Tasks tab's
 * save uses (ai-routing-store.js): a preset applied is one save of the
 * selection document, the document it replaced is kept, and an undo puts
 * that document back exactly. All names and documents here are made up.
 */
import { describe, it, expect, vi } from 'vitest';
import { createAdminIntegrationHandlers } from '../admin-integrations.js';
import { matchPolicy, withAgentAccess } from '../agent-content/admin-access.js';
import { AGENT_USER, CAPABILITY_IDS, generateKey } from '../agent-content/keys.js';
import { MAX_HISTORY, sameChoices } from '../ai/presets.js';
import { selectChain } from '../ai/select.js';
import { PRESETS_DOC_ID } from './ai-routing-store.js';

const context = () => ({ log: vi.fn(), warn: vi.fn(), error: vi.fn() });
const EVERYONE = ['anthropic', 'foundry', 'openai', 'nvidia'];
const MEDIA = ['elevenlabs', 'replicate'];

const guardFor = (role) => ({
  requireRole: vi.fn(async (_request, minimum) =>
    role === 'editor' && minimum === 'editor'
      ? { user: { email: 'owner@example.test' }, role, error: null }
      : { user: null, role: null, error: { status: 403, body: '{}' } }
  ),
});

const request = ({ params = {}, body } = {}) => ({
  query: { get: () => null },
  params,
  json: async () => {
    if (body === undefined) throw new SyntaxError('no body');
    return body;
  },
});

/** The document the tests start from: saved once, with one task the owner set and one tick. */
const stored = () => ({
  id: 'ai-routing',
  version: 2,
  claudeFirst: '2026-12-26',
  global: { priority: EVERYONE.map((provider) => ({ provider, model: null })) },
  tasks: {
    telegram: { mode: 'custom', chain: [{ provider: 'openai', model: 'gpt-5-nano' }], thenGlobal: true, exclude: ['nvidia'] },
    inspector: { mode: 'global' },
  },
  updatedAt: 'r1',
  updatedBy: 'someone@example.test',
});

/**
 * A database in memory that stamps each record like the real one: `_etag`
 * changes on every write, and a guarded write with a stale stamp is refused
 * with 412. `beforeWrite` lets a test slip another write in first.
 */
function memoryStore(docs = { 'ai-routing': stored() }) {
  let stamp = 0;
  const held = new Map(Object.entries(docs).map(([id, doc]) => [id, { ...doc, _etag: `e${(stamp += 1)}` }]));
  const put = (doc) => {
    const next = { ...structuredClone(doc), _etag: `e${(stamp += 1)}` };
    held.set(doc.id, next);
    return next;
  };
  const store = {
    held,
    beforeWrite: null,
    readDoc: vi.fn(async (_c, id) => (held.has(id) ? structuredClone(held.get(id)) : null)),
    queryDocs: vi.fn(async () => []),
    upsertDoc: vi.fn(async (_c, doc) => put(doc)),
    replaceDocIfMatch: vi.fn(async (_c, doc) => {
      const hook = store.beforeWrite;
      store.beforeWrite = null;
      if (hook) hook(doc.id);
      if (held.get(doc.id)?._etag !== doc._etag) throw Object.assign(new Error('precondition failed'), { code: 412 });
      return put(doc);
    }),
    patchDoc: vi.fn(),
    deleteDoc: vi.fn(),
    touch: (id) => put(held.get(id)),
  };
  return store;
}

function setup({ role = 'editor', docs, keyed = EVERYONE } = {}) {
  const store = memoryStore(docs);
  let tick = 0;
  let ids = 0;
  const aiConfigChanged = vi.fn();
  const h = createAdminIntegrationHandlers({
    guard: guardFor(role),
    store,
    now: () => new Date(Date.UTC(2026, 11, 30, 12, 0, (tick += 1))),
    uuid: () => `id-${(ids += 1)}`,
    onAiConfigChanged: aiConfigChanged,
    availableProviders: () => keyed,
    availableMediaProviders: () => MEDIA,
  });
  const ctx = context();
  const call = async (handler, req) => {
    const res = await h[handler](request(req), ctx);
    return { status: res.status, body: JSON.parse(res.body) };
  };
  const choices = () => {
    const { global, tasks } = store.held.get('ai-routing');
    return JSON.stringify({ global, tasks });
  };
  return { h, store, ctx, call, choices, aiConfigChanged, kept: () => store.held.get(PRESETS_DOC_ID) };
}

const preset = (id, action, body) => ({ params: { id, action }, body });

describe('GET cms/ai-routing/presets', () => {
  it('lists the built-in presets by name, an empty history, and the date of the document in force', async () => {
    const { call, store } = setup();
    const { status, body } = await call('getAiPresets');
    expect(status).toBe(200);
    expect(body.presets.map((p) => [p.id, p.builtIn])).toEqual([['site-defaults', true], ['backup-first', true], ['priority-list', true]]);
    expect(body.history).toEqual([]);
    expect(body.updatedAt).toBe('r1');
    // By name only: no order travels with the list.
    expect(JSON.stringify(body)).not.toContain('chain');
    expect(store.upsertDoc).not.toHaveBeenCalled();
    expect(store.replaceDocIfMatch).not.toHaveBeenCalled();
  });
});

describe('a preview', () => {
  it('answers each task’s order today and after, and writes nothing', async () => {
    const { call, store, choices } = setup();
    const before = choices();
    const { status, body } = await call('aiPresetAction', preset('backup-first', 'preview'));
    expect(status).toBe(200);
    expect(body).toMatchObject({ updatedAt: 'r1', label: 'Backup first', errors: [] });
    const row = (task) => body.tasks.find((r) => r.task === task);
    expect(row('forgeDrafting').before.map((s) => s.provider)).toEqual(['anthropic', 'foundry']);
    expect(row('forgeDrafting').after.map((s) => s.provider)).toEqual(['foundry', 'anthropic']);
    expect(row('forgeDrafting').changed).toBe(true);
    // Held by its lock: shown as unchanged, with the reason.
    expect(row('draftWriter')).toMatchObject({ changed: false, kept: { code: 'one-provider' }, only: ['anthropic'] });
    // The task the owner had ticked NVIDIA off for keeps the tick, and the
    // Priority list it had behind its order is still behind it.
    expect(row('telegram').after.map((s) => s.provider)).toEqual(['foundry', 'anthropic', 'openai']);
    expect(row('telegram').removes).toBeNull();
    expect(body.removesFallback).toBe(0);
    expect(choices()).toBe(before);
    expect(store.upsertDoc).not.toHaveBeenCalled();
    expect(store.replaceDocIfMatch).not.toHaveBeenCalled();
  });

  it('is 404 for a preset that is not there and for an action nobody offers', async () => {
    const { call } = setup();
    expect((await call('aiPresetAction', preset('nope', 'preview'))).status).toBe(404);
    expect((await call('aiPresetAction', preset('backup-first', 'delete-everything'))).status).toBe(404);
    expect((await call('aiHistoryAction', preset('nope', 'preview'))).status).toBe(404);
    expect((await call('aiHistoryAction', preset('nope', 'apply'))).status).toBe(404);
  });
});

describe('apply, history and undo', () => {
  it('applies a preset in one guarded save, keeps the earlier document, and undo puts it back byte for byte', async () => {
    const { call, store, choices, kept, aiConfigChanged } = setup();
    const before = choices();

    const applied = await call('aiPresetAction', preset('backup-first', 'apply', { updatedAt: 'r1' }));
    expect(applied.status).toBe(200);
    expect(applied.body.kept).toBe(true);
    expect(choices()).not.toBe(before);
    const doc = store.held.get('ai-routing');
    expect(doc).toMatchObject({ version: 2, claudeFirst: '2026-12-26', updatedBy: 'owner@example.test' });
    expect(doc.tasks.forgeDrafting.chain.map((s) => s.provider)).toEqual(['foundry', 'anthropic']);
    expect(doc.tasks.telegram.exclude).toEqual(['nvidia']);
    // The selection document went through the guarded write, with the stamp that was read.
    expect(store.replaceDocIfMatch.mock.calls[0][1]).toMatchObject({ id: 'ai-routing', _etag: 'e1' });
    expect(aiConfigChanged).toHaveBeenCalledTimes(1);

    // The history: one row, the document as it was, who replaced it and with what.
    expect(kept().history).toHaveLength(1);
    expect(kept().history[0]).toMatchObject({ kind: 'preset', label: 'Backup first', by: 'owner@example.test' });
    expect(JSON.stringify({ global: kept().history[0].selection.global, tasks: kept().history[0].selection.tasks })).toBe(before);

    const listed = (await call('getAiPresets')).body;
    expect(listed.history).toEqual([{ id: kept().history[0].id, at: kept().history[0].at, by: 'owner@example.test', kind: 'preset', label: 'Backup first' }]);

    // Undo: previewed first, then restored against the date the preview gave.
    const undoPreview = await call('aiHistoryAction', preset(listed.history[0].id, 'preview'));
    expect(undoPreview.body.tasks.find((r) => r.task === 'forgeDrafting').after.map((s) => s.provider)).toEqual(['anthropic', 'foundry']);
    const undone = await call('aiHistoryAction', preset(listed.history[0].id, 'restore', { updatedAt: undoPreview.body.updatedAt }));
    expect(undone.status).toBe(200);
    expect(choices()).toBe(before);
    // The undo is itself kept, so it can be undone.
    expect(kept().history.map((row) => row.kind)).toEqual(['undo', 'preset']);
    expect(aiConfigChanged).toHaveBeenCalledTimes(2);
  });

  it('resolves, after an apply, to exactly what the preview said', async () => {
    const { call, store } = setup();
    const { body: preview } = await call('aiPresetAction', preset('priority-list', 'preview'));
    await call('aiPresetAction', preset('priority-list', 'apply', { updatedAt: preview.updatedAt }));
    const { global, tasks } = store.held.get('ai-routing');
    const availability = { keyed: [...EVERYONE, ...MEDIA], enabled: [...EVERYONE, ...MEDIA] };
    for (const row of preview.tasks) {
      const { chain } = selectChain({ task: row.task, selection: { version: 2, global, tasks }, catalog: null, availability });
      expect(chain.map((s) => s.provider), row.task).toEqual(row.after.map((s) => s.provider));
    }
  });

  it('keeps a hand edit from the Tasks tab too, with the page’s note of what it was', async () => {
    const { call, choices, kept } = setup();
    const before = choices();
    const body = { ...stored(), tasks: { ...stored().tasks, inspector: { mode: 'recommended' } }, change: { kind: 'group', label: 'Review and checks' } };
    const saved = await call('putAiRouting', { body });
    expect(saved.status).toBe(200);
    expect(saved.body.kept).toBe(true);
    expect(kept().history[0]).toMatchObject({ kind: 'group', label: 'Review and checks' });
    await call('aiHistoryAction', preset(kept().history[0].id, 'restore', { updatedAt: saved.body.updatedAt }));
    expect(choices()).toBe(before);
  });

  it('keeps nothing for a save that changes no choice', async () => {
    const { call, kept } = setup();
    const saved = await call('putAiRouting', { body: stored() });
    expect(saved.status).toBe(200);
    expect(saved.body.kept).toBeNull();
    expect(kept()).toBeUndefined();
  });

  it('keeps at most twenty earlier documents', async () => {
    const { call, kept } = setup();
    let updatedAt = 'r1';
    for (let n = 0; n < MAX_HISTORY + 3; n += 1) {
      const id = n % 2 ? 'site-defaults' : 'backup-first';
      updatedAt = (await call('aiPresetAction', preset(id, 'apply', { updatedAt }))).body.updatedAt;
    }
    expect(kept().history).toHaveLength(MAX_HISTORY);
  });

  /** A store whose presets document cannot be written. */
  const cannotKeep = (store) => {
    const write = store.upsertDoc.getMockImplementation();
    store.upsertDoc.mockImplementation(async (c, doc) => {
      if (doc.id === PRESETS_DOC_ID) throw Object.assign(new Error('secret words from the database'), { code: 'ECONNRESET' });
      return write(c, doc);
    });
  };

  it('changes nothing when the earlier document cannot be kept first, and says so', async () => {
    const { call, store, ctx, choices, aiConfigChanged } = setup();
    const before = choices();
    cannotKeep(store);
    const applied = await call('aiPresetAction', preset('backup-first', 'apply', { updatedAt: 'r1' }));
    expect(applied.status).toBe(503);
    expect(applied.body.error).toBe('The earlier version could not be kept for undo, so nothing was changed. Try again in a moment.');
    expect(choices()).toBe(before);
    expect(store.held.get('ai-routing')._etag).toBe('e1');
    expect(aiConfigChanged).not.toHaveBeenCalled();
    const logged = JSON.stringify(ctx.warn.mock.calls);
    expect(logged).toContain('ECONNRESET');
    expect(logged).not.toContain('secret words');
    expect(logged).not.toContain('owner@example.test');
  });

  it('keeps the earlier document before it writes the change', async () => {
    const { call, store } = setup();
    const order = [];
    const upsert = store.upsertDoc.getMockImplementation();
    const replace = store.replaceDocIfMatch.getMockImplementation();
    store.upsertDoc.mockImplementation(async (c, doc) => (order.push(doc.id), upsert(c, doc)));
    store.replaceDocIfMatch.mockImplementation(async (c, doc) => (order.push(doc.id), replace(c, doc)));
    await call('aiPresetAction', preset('backup-first', 'apply', { updatedAt: 'r1' }));
    expect(order).toEqual([PRESETS_DOC_ID, 'ai-routing']);
  });

  it('the Tasks tab’s own save is as it was: it stands when the earlier document cannot be kept, and says so', async () => {
    const { call, store } = setup();
    cannotKeep(store);
    const saved = await call('putAiRouting', { body: { ...stored(), tasks: { ...stored().tasks, inspector: { mode: 'recommended' } } } });
    expect(saved.status).toBe(200);
    expect(saved.body.kept).toBe(false);
    expect(store.held.get('ai-routing').tasks.inspector).toEqual({ mode: 'recommended' });
  });
});

describe('after "Site defaults", the Tasks tab can still say "follow the Priority list"', () => {
  // The Tasks tab leaves a task out of its save to mean Global. The save can
  // tell that from "say nothing" only when the task had an entry, so a
  // preset must never remove one.
  it.each(['forgeDrafting', 'telegram', 'documentNotes'])('%s: left out of the page’s save, it is stored as Global and resolves by the list', async (task) => {
    const { call, store } = setup();
    const applied = await call('aiPresetAction', preset('site-defaults', 'apply', { updatedAt: 'r1' }));
    expect(applied.status).toBe(200);
    expect(store.held.get('ai-routing').tasks[task].mode).toBe('custom');

    const { global, tasks } = applied.body.selection;
    const without = Object.fromEntries(Object.entries(tasks).filter(([name]) => name !== task));
    const saved = await call('putAiRouting', { body: { version: 2, global, tasks: without, updatedAt: applied.body.updatedAt } });
    expect(saved.status).toBe(200);
    expect(store.held.get('ai-routing').tasks[task]).toEqual({ mode: 'global' });

    const doc = store.held.get('ai-routing');
    const availability = { keyed: [...EVERYONE, ...MEDIA], enabled: [...EVERYONE, ...MEDIA] };
    const { mode, chain } = selectChain({ task, selection: { version: 2, global: doc.global, tasks: doc.tasks }, catalog: null, availability });
    expect(mode).toBe('global');
    expect(chain.every((step) => step.selection === 'global')).toBe(true);
    expect(chain[0].model).toBeNull();
  });

  it('writes an entry for every task and removes none', async () => {
    const { call, store } = setup();
    await call('aiPresetAction', preset('site-defaults', 'apply', { updatedAt: 'r1' }));
    const { tasks } = store.held.get('ai-routing');
    for (const task of ['telegram', 'inspector', 'forgeDrafting', 'critique', 'podcastVoice']) expect(tasks[task], task).toBeTruthy();
    // The tick the owner had set is still there.
    expect(tasks.telegram.exclude).toEqual(['nvidia']);
  });
});

describe('a change made elsewhere', () => {
  it('409 and nothing written when the page’s date is not the one in force', async () => {
    const { call, choices, kept } = setup();
    const before = choices();
    const res = await call('aiPresetAction', preset('backup-first', 'apply', { updatedAt: 'an-older-read' }));
    expect(res.status).toBe(409);
    expect(res.body.updatedAt).toBe('r1');
    expect((await call('aiPresetAction', preset('backup-first', 'apply'))).status).toBe(409);
    expect(choices()).toBe(before);
    expect(kept()).toBeUndefined();
  });

  it('409 and nothing written when another save lands between the read and the write (the 412)', async () => {
    const { call, store, kept, aiConfigChanged } = setup();
    store.beforeWrite = (id) => store.touch(id);
    const res = await call('aiPresetAction', preset('backup-first', 'apply', { updatedAt: 'r1' }));
    expect(res.status).toBe(409);
    expect(store.held.get('ai-routing').tasks).toEqual(stored().tasks);
    // The row kept beforehand stays: a spare copy of the choices still in force.
    expect(kept().history).toHaveLength(1);
    expect(sameChoices(kept().history[0].selection, stored())).toBe(true);
    expect(aiConfigChanged).not.toHaveBeenCalled();
  });

  it('the Tasks tab’s own save is guarded the same way', async () => {
    const { call, store } = setup();
    store.beforeWrite = (id) => store.touch(id);
    const res = await call('putAiRouting', { body: { ...stored(), tasks: {} } });
    expect(res.status).toBe(409);
    expect(store.held.get('ai-routing').tasks).toEqual(stored().tasks);
  });

  it('a history row written at the same moment as another is not lost', async () => {
    const { call, store, kept } = setup();
    const first = await call('aiPresetAction', preset('backup-first', 'apply', { updatedAt: 'r1' }));
    // The next write of the presets document loses once to another writer, then lands.
    const real = store.replaceDocIfMatch.getMockImplementation();
    let lost = 0;
    store.replaceDocIfMatch.mockImplementation(async (c, doc) => {
      if (doc.id === PRESETS_DOC_ID && lost === 0) {
        lost += 1;
        store.touch(PRESETS_DOC_ID);
      }
      return real(c, doc);
    });
    const second = await call('aiPresetAction', preset('site-defaults', 'apply', { updatedAt: first.body.updatedAt }));
    expect(second.body.kept).toBe(true);
    expect(kept().history.map((row) => row.label)).toEqual(['Site defaults', 'Backup first']);
    expect(lost).toBe(1);
  });
});

describe('the same check as the Tasks tab’s save', () => {
  it('refuses an undo that would leave a task with no model, with the save’s own sentence', async () => {
    // The earlier document gave Telegram to OpenAI alone; OpenAI has no key now.
    const earlier = { ...stored(), tasks: { telegram: { mode: 'custom', chain: [{ provider: 'openai', model: null }], thenGlobal: false } } };
    const docs = {
      'ai-routing': stored(),
      [PRESETS_DOC_ID]: { id: PRESETS_DOC_ID, presets: [], history: [{ id: 'h1', at: 't', by: 'someone@example.test', kind: 'edit', label: '', selection: earlier }] },
    };
    const { call, choices } = setup({ docs, keyed: ['anthropic', 'foundry'] });
    const before = choices();
    const preview = await call('aiHistoryAction', preset('h1', 'preview'));
    expect(preview.body.errors[0]).toMatch(/tasks\.telegram: this task would have no model/);
    const res = await call('aiHistoryAction', preset('h1', 'restore', { updatedAt: 'r1' }));
    expect(res.status).toBe(400);
    expect(res.body.error).toBe(preview.body.errors[0]);
    expect(choices()).toBe(before);
  });
});

describe('saved presets', () => {
  it('saves the choices in force under a name, applies them later, and deletes the preset', async () => {
    const { call, store, choices, kept } = setup();
    const before = choices();
    const start = structuredClone(store.held.get('ai-routing'));
    const saved = await call('saveAiPreset', { body: { name: '  My   usual  ' } });
    expect(saved.status).toBe(201);
    expect(saved.body.preset).toMatchObject({ name: 'My usual', builtIn: false, createdBy: 'owner@example.test' });
    const id = saved.body.preset.id;
    expect(kept().presets[0]).toMatchObject({ id, name: 'My usual' });
    // It holds orders and the Priority list, never a "never use" tick.
    expect(JSON.stringify(kept().presets[0])).not.toContain('exclude');

    const moved = await call('aiPresetAction', preset('site-defaults', 'apply', { updatedAt: 'r1' }));
    expect(choices()).not.toBe(before);
    const back = await call('aiPresetAction', preset(id, 'apply', { updatedAt: moved.body.updatedAt }));
    expect(back.status).toBe(200);
    // The same choices; a task's shipped order is now written out where there was no entry.
    expect(sameChoices(store.held.get('ai-routing'), start)).toBe(true);
    expect(store.held.get('ai-routing').tasks.telegram).toEqual(start.tasks.telegram);

    expect((await call('getAiPresets')).body.presets.map((p) => p.name)).toContain('My usual');
    expect((await call('deleteAiPreset', { params: { id } })).status).toBe(200);
    expect(kept().presets).toEqual([]);
    expect((await call('deleteAiPreset', { params: { id } })).status).toBe(404);
    // Deleting a preset leaves the history alone.
    expect(kept().history).toHaveLength(2);
  });

  it('refuses a missing name, a name already used and a built-in preset’s deletion', async () => {
    const { call } = setup();
    expect((await call('saveAiPreset', { body: {} })).status).toBe(400);
    expect((await call('saveAiPreset', {})).status).toBe(400);
    expect((await call('saveAiPreset', { body: { name: 'Backup first' } })).status).toBe(400);
    await call('saveAiPreset', { body: { name: 'Mine' } });
    expect((await call('saveAiPreset', { body: { name: 'mine' } })).status).toBe(400);
    const res = await call('deleteAiPreset', { params: { id: 'site-defaults' } });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('A built-in preset cannot be deleted.');
  });
});

describe('who may use these routes', () => {
  const ROUTES = [
    ['getAiPresets', {}],
    ['saveAiPreset', { body: { name: 'Mine' } }],
    ['deleteAiPreset', { params: { id: 'x' } }],
    ['aiPresetAction', preset('backup-first', 'apply', { updatedAt: 'r1' })],
    ['aiHistoryAction', preset('h1', 'restore', { updatedAt: 'r1' })],
  ];

  it('asks for the editor role, the role the Tasks tab’s save asks for', async () => {
    const { h, ctx } = setup();
    const guard = guardFor('editor');
    const handlers = createAdminIntegrationHandlers({ guard, store: memoryStore(), availableProviders: () => EVERYONE });
    for (const [name, req] of [...ROUTES, ['putAiRouting', { body: stored() }], ['getAiRouting', {}]]) {
      await handlers[name](request(req), ctx);
    }
    expect(new Set(guard.requireRole.mock.calls.map(([, role]) => role))).toEqual(new Set(['editor']));
    expect(h).toBeTruthy();
  });

  it('is refused below editor before anything is read', async () => {
    const { call, store } = setup({ role: 'viewer' });
    for (const [name, req] of ROUTES) expect((await call(name, req)).status, name).toBe(403);
    expect(store.readDoc).not.toHaveBeenCalled();
    expect(store.upsertDoc).not.toHaveBeenCalled();
    expect(store.replaceDocIfMatch).not.toHaveBeenCalled();
  });

  it('is in the agent key table no more than the selection document itself: not at all', () => {
    const PATHS = [
      ['GET', 'cms/ai-routing'],
      ['PUT', 'cms/ai-routing'],
      ['GET', 'cms/ai-routing/effective'],
      ['GET', 'cms/ai-routing/presets'],
      ['POST', 'cms/ai-routing/presets'],
      ['DELETE', 'cms/ai-routing/presets/some-id'],
      ['POST', 'cms/ai-routing/presets/backup-first/preview'],
      ['POST', 'cms/ai-routing/presets/backup-first/apply'],
      ['POST', 'cms/ai-routing/history/some-id/preview'],
      ['POST', 'cms/ai-routing/history/some-id/restore'],
    ];
    for (const [method, path] of PATHS) expect(matchPolicy(method, path), `${method} ${path}`).toBeNull();
  });

  it('refuses an agent key with every switch on, reading and changing nothing', async () => {
    const record = { id: 'agent_content_key:koda', capabilities: Object.fromEntries(CAPABILITY_IDS.map((id) => [id, true])) };
    const audits = [];
    const guard = withAgentAccess(
      { requireRole: vi.fn(), requireUser: vi.fn() },
      { agentGuard: { authenticate: vi.fn(async () => ({ record, user: AGENT_USER, error: null })) }, auditDenial: (entry) => audits.push(entry), env: {} }
    );
    const store = memoryStore();
    const h = createAdminIntegrationHandlers({ guard, store, availableProviders: () => EVERYONE });
    const key = generateKey();
    const keyed = (method, path, req) => ({
      ...request(req),
      method,
      url: `https://api.example.test/api/${path}`,
      headers: { get: (name) => (name.toLowerCase() === 'authorization' ? `Bearer ${key}` : null) },
    });
    const answers = [
      await h.getAiPresets(keyed('GET', 'cms/ai-routing/presets'), context()),
      await h.saveAiPreset(keyed('POST', 'cms/ai-routing/presets', { body: { name: 'Mine' } }), context()),
      await h.aiPresetAction(keyed('POST', 'cms/ai-routing/presets/backup-first/apply', preset('backup-first', 'apply', { updatedAt: 'r1' })), context()),
      await h.aiHistoryAction(keyed('POST', 'cms/ai-routing/history/h1/restore', preset('h1', 'restore', { updatedAt: 'r1' })), context()),
      await h.getAiRoutingEffective(keyed('GET', 'cms/ai-routing/effective'), context()),
    ];
    for (const res of answers) expect(res.status).toBe(403);
    expect(store.readDoc).not.toHaveBeenCalled();
    expect(store.upsertDoc).not.toHaveBeenCalled();
    expect(store.replaceDocIfMatch).not.toHaveBeenCalled();
    expect(audits.map((row) => row.reason)).toEqual(Array(answers.length).fill('route-not-allowed'));
  });
});
