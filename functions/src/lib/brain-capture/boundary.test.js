/**
 * The promises around the capture routes (#2476), each through the real code
 * on the other side: a stored candidate is in no reading of the Second Brain,
 * a key whose switch is off (or was never stored) can neither send nor ask,
 * over REST and over MCP, and no key, whatever its switches, can use the
 * owner's captures window. Made-up ids only.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { memoryStore as brainStore } from '../../../test/brain-store.js';
import { memoryStore } from '../../../test/memory-store.js';
import { POLICY, withAgentAccess } from '../agent-content/admin-access.js';
import { createAgentContentGuard } from '../agent-content/guard.js';
import { createAgentContentHandlers } from '../agent-content/handlers.js';
import { AGENT_KEYS, CAPABILITY_IDS, buildKeyRecord, generateKey } from '../agent-content/keys.js';
import { createAgentContentMcp } from '../agent-content/mcp.js';
import * as actions from '../brain/handler-actions.js';
import { createBrainIndexer } from '../brain/indexing.js';
import { RECORDS, SEARCH } from '../brain/model.js';
import { createBrainRepository } from '../brain/repository.js';
import { createSourceService } from '../brain/sources.js';
import { createCaptureHandlers } from './handlers.js';
import { sourceNoteId } from './decide.js';
import { createNewsCounter } from './news-signals.js';
import { createCaptureRouter } from './router.js';
import { hashIndexId } from './same-words.js';
import { createCaptureWindowHandlers } from './window.js';

const OWNER = '00000000-0000-0000-0000-000000000001';
const ENV = {
  BRAIN_ENABLED: 'true',
  BRAIN_OWNER_OID: OWNER,
  BRAIN_OWNER_TENANT_ID: '00000000-0000-0000-0000-000000000002',
};
const CAPTURE = { text: 'Example zebrafinch idea.', sourceId: 'msg-0001', authorship: 'owner-words' };
const context = { log: vi.fn(), error: vi.fn(), warn: vi.fn() };
const asking = (query = '', params = {}, body = {}) => ({
  params,
  query: new URLSearchParams(query),
  headers: { get: () => null },
  json: async () => body,
});

/** A Second Brain with one note and one stored candidate, indexed. */
async function workspace() {
  const { store, batch } = brainStore();
  store.incrementIf = async () => {
    throw Object.assign(new Error('not found'), { code: 404 });
  };
  const repo = createBrainRepository(store, OWNER, batch);
  const note = {
    id: 'note-1',
    type: 'note',
    title: 'Example zebrafinch note',
    body: 'Example text.',
    tags: [],
    links: [],
    collections: [],
    urls: [],
    archived: false,
    inbox: false,
  };
  await repo.commit(note, { mutationId: 'mutation-0001' });
  const captures = createCaptureHandlers({ store, env: ENV });
  const sent = JSON.parse((await captures.submit(asking('', {}, CAPTURE), context, { user: { agent: 'koda' } })).body);
  const id = `candidate_${sent.receiptId}`;
  expect(await store.readDoc(RECORDS, id, OWNER)).toMatchObject({ text: CAPTURE.text });
  const indexer = createBrainIndexer(repo);
  await indexer.start();
  while (await indexer.step());
  return { id, store, ctx: { repo, env: ENV, sources: createSourceService(repo), indexer } };
}
const idsOf = (items) => items.map((item) => item.id);

describe('a stored candidate and the readings of the Second Brain', () => {
  it('is in none of them, while the note beside it is in each', async () => {
    const { id, store, ctx } = await workspace();
    expect(idsOf((await actions.list(ctx, asking())).items)).toEqual(['note-1']);
    expect(idsOf((await actions.search(ctx, asking('', {}, { q: 'zebrafinch' }))).items)).toEqual(['note-1']);
    expect(idsOf((await actions.graph(ctx, asking())).nodes)).toEqual(['note-1']);
    expect(idsOf((await actions.syncPull(ctx, asking('cursor=0'))).items)).toEqual(['note-1']);
    expect(idsOf((await actions.syncReferences(ctx, asking())).items)).toEqual([]);
    // The rebuild wrote no index entry for it, not even an empty one.
    expect(await store.readDoc(SEARCH, 'note-1', OWNER)).toMatchObject({ type: 'search-item' });
    expect(await store.readDoc(SEARCH, id, OWNER)).toBeNull();
    // And it cannot be opened by its id.
    await expect(actions.get(ctx, asking('', { id }))).rejects.toMatchObject({ status: 404 });
  });

  it('becomes one ordinary note once the router admits it, and the router\'s own records stay out of every reading', async () => {
    const { store, ctx } = await workspace();
    const captures = createCaptureHandlers({ store, env: ENV });
    const text = 'Terraform modules and GitHub Actions for an example zebrafinch landing zone.';
    const send = async (sourceId) =>
      JSON.parse((await captures.submit(asking('', {}, { ...CAPTURE, text, sourceId }), context, { user: { agent: 'koda' } })).body);
    const router = createCaptureRouter({ store, repo: ctx.repo, sources: ctx.sources, ownerId: OWNER });
    const noteId = sourceNoteId('koda', 'msg-0002');

    const first = await send('msg-0002');
    expect(await router.route(`candidate_${first.receiptId}`)).toEqual({ outcome: 'admitted' });
    // The same words from another source join that note, through the real repository's version check.
    const again = await send('msg-0003');
    expect(await router.route(`candidate_${again.receiptId}`)).toEqual({ outcome: 'admitted' });

    const saved = await ctx.repo.read(noteId);
    expect(saved).toMatchObject({ type: 'note', inbox: true, version: 2, tags: ['capture', 'topic/devops'] });
    expect(saved.properties.capture.receipts).toEqual([first.receiptId, again.receiptId]);

    const both = ['note-1', noteId].sort();
    expect(idsOf((await actions.list(ctx, asking())).items).sort()).toEqual(both);
    expect(idsOf((await actions.search(ctx, asking('', {}, { q: 'zebrafinch' }))).items).sort()).toEqual(both);
    expect(idsOf((await actions.graph(ctx, asking())).nodes).sort()).toEqual(both);
    const hash = (await store.readDoc(RECORDS, `candidate_${first.receiptId}`, OWNER)).contentHash;
    const index = await store.readDoc(RECORDS, hashIndexId(hash), OWNER);
    expect(index).toMatchObject({ type: 'capture-index', noteId });
    await expect(actions.get(ctx, asking('', { id: index.id }))).rejects.toMatchObject({ status: 404 });
  });
});

describe('the news count and the rest of the site', () => {
  it('its records are in no reading of the Second Brain', async () => {
    const { store, ctx } = await workspace();
    const count = createNewsCounter({ createDoc: store.createDoc, ownerId: OWNER });
    await count([{ url: 'https://news.example/zebrafinch', title: 'Example zebrafinch Terraform news' }]);
    const [signal] = [...store.docs.values()].filter((doc) => doc.type === 'news-signal');
    expect(signal.ownerId).toBe(OWNER);
    expect(JSON.stringify(signal)).not.toMatch(/zebrafinch/i);
    await ctx.indexer.start();
    while (await ctx.indexer.step());
    expect(idsOf((await actions.list(ctx, asking())).items)).toEqual(['note-1']);
    expect(idsOf((await actions.search(ctx, asking('', {}, { q: 'devops' }))).items)).toEqual([]);
    expect(idsOf((await actions.graph(ctx, asking())).nodes)).toEqual(['note-1']);
    expect(idsOf((await actions.syncPull(ctx, asking('cursor=0'))).items)).toEqual(['note-1']);
    expect(await store.readDoc(SEARCH, signal.id, OWNER)).toBeNull();
    await expect(actions.get(ctx, asking('', { id: signal.id }))).rejects.toMatchObject({ status: 404 });
  });

  it('is read by the owner\'s captures window and written by the RSS ingest, and by nothing else', () => {
    const src = fileURLToPath(new URL('../..', import.meta.url));
    const sources = readdirSync(src, { recursive: true })
      .map((name) => String(name).replace(/\\/g, '/'))
      .filter((name) => name.endsWith('.js') && !name.endsWith('.test.js'))
      .map((name) => ({ name, text: readFileSync(join(src, name), 'utf8') }));
    const importersOf = (module) => sources.filter(({ text }) => text.includes(`/${module}.js'`)).map(({ name }) => name).sort();
    expect(importersOf('signals-read')).toEqual(['lib/brain-capture/window.js']);
    expect(importersOf('news-signals')).toEqual([
      'functions/rss-jobs.js',
      'lib/brain-capture/shadow-rules.js',
      'lib/brain-capture/signals-read.js',
    ]);
  });
});

describe('a key whose capture switch is off', () => {
  function site(capabilities) {
    const secret = generateKey();
    const store = memoryStore();
    store.incrementIf = vi.fn(async () => {
      throw Object.assign(new Error('not found'), { code: 404 });
    });
    store.patchDoc = vi.fn(async () => {});
    const useKey = async (agentId) => {
      const record = buildKeyRecord({ secret, actor: 'owner@example.com', agentId });
      delete record.capabilities['brain.capture'];
      Object.assign(record.capabilities, capabilities);
      await store.upsertDoc('admin_config', record);
    };
    const guard = createAgentContentGuard({ store });
    const over = (inner) =>
      createAgentContentHandlers({ guard: inner, store, publicStore: store, captureStore: store, env: ENV });
    const request = (body, params = {}) => ({
      params,
      headers: { get: (name) => (name.toLowerCase() === 'authorization' ? `Bearer ${secret}` : null) },
      json: async () => body,
      text: async () => JSON.stringify(body),
    });
    const mcp = createAgentContentMcp({ guard, handlersFor: over });
    const post = async (method, params) =>
      JSON.parse((await mcp.post(request({ jsonrpc: '2.0', id: 1, method, params }), context)).body);
    const rpc = async (method, params) => (await post(method, params)).result;
    return { store, useKey, rest: over(guard), request, post, rpc };
  }
  const RECEIPT = `cap_${'0'.repeat(40)}`;
  const written = (store) => store.createDoc.mock.calls.filter(([container]) => container === RECORDS);

  it.each(AGENT_KEYS.map((key) => key.id))(
    'is refused over REST and MCP when the stored record never had the switch (%s)',
    async (agentId) => {
      const { store, useKey, rest, request, rpc } = site();
      await useKey(agentId);
      expect((await rest.submitCandidate(request(CAPTURE), context)).status).toBe(403);
      expect((await rest.candidateStatus(request(null, { receiptId: RECEIPT }), context)).status).toBe(403);
      const sent = await rpc('tools/call', { name: 'send_capture', arguments: CAPTURE });
      expect(sent).toMatchObject({ isError: true, structuredContent: { code: 'FORBIDDEN' } });
      const asked = await rpc('tools/call', { name: 'get_capture_status', arguments: { receiptId: RECEIPT } });
      expect(asked).toMatchObject({ isError: true, structuredContent: { code: 'FORBIDDEN' } });
      const { tools } = await rpc('tools/list');
      expect(tools.map((tool) => tool.name).filter((name) => name.includes('capture'))).toEqual([]);
      expect(written(store)).toEqual([]);
    },
  );

  it('works over both once the switch is on, so the refusals above are the switch', async () => {
    const { store, useKey, rest, request, rpc } = site({ 'brain.capture': true });
    await useKey('koda');
    expect((await rest.submitCandidate(request(CAPTURE), context)).status).toBe(202);
    const sent = await rpc('tools/call', { name: 'send_capture', arguments: { ...CAPTURE, sourceId: 'msg-0002' } });
    expect(sent).toMatchObject({ isError: false, structuredContent: { status: 'received' } });
    expect(written(store)).toHaveLength(2);
  });

  it('is told over MCP that authorship is required', async () => {
    const { store, useKey, post, rpc } = site({ 'brain.capture': true });
    await useKey('koda');
    const { tools } = await rpc('tools/list');
    expect(tools.find((tool) => tool.name === 'send_capture').inputSchema.required).toContain('authorship');
    const { text, sourceId } = CAPTURE;
    const refused = await post('tools/call', { name: 'send_capture', arguments: { text, sourceId } });
    expect(refused.error.message).toBe('authorship is required');
    expect(written(store)).toEqual([]);
  });
});

describe('an agent key and the owner\'s captures window', () => {
  const ROUTES = [
    ['overview', 'GET', 'cms/brain/captures'],
    ['setRouter', 'PUT', 'cms/brain/captures/router'],
    ['rescue', 'POST', `cms/brain/captures/cap_${'0'.repeat(40)}/rescue`],
    ['makeNote', 'POST', `cms/brain/captures/cap_${'0'.repeat(40)}/note`],
    ['routeAgain', 'POST', `cms/brain/captures/cap_${'0'.repeat(40)}/route`],
  ];

  it.each(AGENT_KEYS.map((key) => key.id))('refuses every route to a key with every switch on (%s)', async (agentId) => {
    const secret = generateKey();
    const store = memoryStore();
    store.incrementIf = vi.fn(async () => {
      throw Object.assign(new Error('not found'), { code: 404 });
    });
    store.patchDoc = vi.fn(async () => {});
    const record = buildKeyRecord({ secret, actor: 'owner@example.com', agentId });
    for (const id of CAPABILITY_IDS) record.capabilities[id] = true;
    await store.upsertDoc('admin_config', record);
    const person = vi.fn();
    const auditDenial = vi.fn();
    const guard = withAgentAccess({ requireRole: person }, { agentGuard: createAgentContentGuard({ store }), auditDenial, env: ENV });
    const routes = createCaptureWindowHandlers({ guard, repo: { store, ownerId: OWNER }, env: ENV, log: context });
    for (const [action, method, path] of ROUTES) {
      const answer = await routes[action](
        {
          method,
          url: `https://hcw.invalid/api/${path}`,
          params: { receiptId: `cap_${'0'.repeat(40)}` },
          headers: { get: (name) => (name.toLowerCase() === 'authorization' ? `Bearer ${secret}` : null) },
          json: async () => ({ paused: true }),
        },
        context,
      );
      expect([action, answer.status]).toEqual([action, 403]);
      expect(auditDenial).toHaveBeenLastCalledWith(expect.objectContaining({ reason: 'route-not-allowed', agent: agentId }));
    }
    expect(person).not.toHaveBeenCalled();
    expect(store.queryDocs).not.toHaveBeenCalled();
    expect(await store.readDoc(RECORDS, 'capture-router', OWNER)).toBeNull();
  });

  it('has no captures route in the keys\' own table', () => {
    expect(POLICY.filter((row) => row.route.startsWith('cms/brain/captures'))).toEqual([]);
  });
});
