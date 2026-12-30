/**
 * The Bee view and the collector over an in-memory store and a made-up Bee
 * (ADR 0058). Everything said here is invented for the test.
 */
import { describe, it, expect, vi } from 'vitest';
import { memoryStore } from '../../../test/brain-store.js';
import { createRoleGuard } from '../auth/require-role.js';
import { createBrainHandlers } from '../brain/handlers.js';
import { createBrainRepository } from '../brain/repository.js';
import { createSourceService } from '../brain/sources.js';
import { validateRecord } from '../brain/model.js';
import { createBeeHandlers } from './handlers.js';
import { LEASE_MS, collectVoiceNotes } from './collector.js';
import { createBeeClient } from './client.js';
import { markIdOf, noteIdOf, titleOf, transcriptMarkdown } from './notes.js';

const env = {
  BRAIN_ENABLED: 'true',
  BRAIN_OWNER_OID: 'owner',
  BRAIN_OWNER_TENANT_ID: 'tenant',
  BRAIN_SYNC_CLIENT_ID: 'desktop',
  BEE_API_TOKEN: 'not-a-real-token',
};
const START = 1798000000000;
const voice = (id, text, more = {}) => ({ id, text, state: 'READY', created_at: START, updated_at: START, ...more });
const talk = (id, summary, more = {}) => ({
  id,
  start_time: START,
  end_time: START + 600000,
  summary,
  short_summary: null,
  state: 'COMPLETED',
  transcriptions: [
    {
      realtime: false,
      utterances: [
        { speaker: 'Alex Example', text: 'Shall we start?', spoken_at: 1 },
        { speaker: 'Me', text: 'Yes, with the diagram.', spoken_at: 2 },
      ],
    },
  ],
  ...more,
});

/** A made-up Bee: `notes`, `talks`, what changed, and an answer to force. */
function fakeBee() {
  const bee = { notes: [], talks: [], changed: [], refuse: null, staleCursor: false, calls: [] };
  const answer = (status, body) => ({ ok: status < 300, status, headers: { get: () => null }, text: async () => JSON.stringify(body) });
  bee.fetchImpl = async (address) => {
    const url = new URL(address);
    bee.calls.push(url.pathname + url.search);
    if (bee.refuse) return answer(bee.refuse, {});
    const [, , list, id] = url.pathname.split('/');
    if (list === 'changes') {
      if (url.searchParams.get('cursor') && bee.staleCursor) return answer(400, { error: 'cursor_too_old' });
      return answer(200, { journals: url.searchParams.get('cursor') ? bee.changed : [], next_cursor: `c${bee.calls.length}` });
    }
    const all = list === 'journals' ? bee.notes : bee.talks;
    if (!id) return answer(200, { [list]: all, next_cursor: null });
    const found = all.find((one) => String(one.id) === id);
    if (!found) return answer(404, {});
    if (found.broken) return answer(500, {});
    return answer(200, list === 'journals' ? found : { conversation: found, timezone: 'UTC' });
  };
  return bee;
}
const clientOptions = (bee) => ({ fetchImpl: bee.fetchImpl, resolve: async () => ({ address: '93.184.216.34' }), dispatcherFor: () => null });

const owner = { oid: 'owner', tid: 'tenant', scp: 'access_as_admin', roles: ['Admin'], azp: 'spa' };
const guardFor = (user, delegatedScope = 'access_as_admin') =>
  createRoleGuard({ verifier: { verify: async () => user }, delegatedScope, lookupAdmin: async () => ({ active: true, role: 'editor' }) });

async function setup({ user = owner, settings = env, words = ['Acme'], timerOn = true } = {}) {
  const { store, batch } = memoryStore();
  const repo = createBrainRepository(store, 'owner', batch);
  const bee = fakeBee();
  const log = { error: vi.fn(), warn: vi.fn(), log: vi.fn() };
  const beeRoutes = createBeeHandlers({ guard: guardFor(user), repo, env: settings, log, clientOptions: clientOptions(bee), timerOn: async () => timerOn });
  const brainRoutes = (who = user) =>
    createBrainHandlers({
      guard: { requireRole: async () => ({ user: who }) },
      syncGuard: { requireRole: async () => ({ user: { ...owner, azp: 'desktop' } }) },
      repo,
      env: settings,
      log,
    });
  const send = async (route, { body = {}, id, query = '' } = {}) => {
    const answer = await route(
      {
        params: { id },
        query: new URLSearchParams(query),
        headers: { get: (name) => (name === 'authorization' ? 'Bearer fake' : null) },
        json: async () => body,
        url: 'https://hcw.invalid/',
      },
      log,
    );
    return { status: answer.status, body: JSON.parse(answer.body), headers: answer.headers };
  };
  if (words) await repo.putInternal({ id: 'bee-settings', type: 'bee-settings', holdWords: words });
  const client = createBeeClient({ token: 'not-a-real-token', ...clientOptions(bee) });
  const collect = (more = {}) => collectVoiceNotes({ repo, sources: createSourceService(repo), client, ...more });
  const inbox = async () => (await repo.list({})).map((item) => item.body);
  return { store, repo, bee, log, beeRoutes, brainRoutes, send, collect, inbox };
}

describe('collecting voice notes', () => {
  it('collects nothing until the owner has said what must stay out', async () => {
    const { bee, collect, beeRoutes, send } = await setup({ words: null });
    bee.notes = [voice('a', 'An idea.')];
    expect(await collect()).toEqual({ ran: false, reason: 'no-hold-words' });
    expect(bee.calls).toEqual([]);
    expect(await send(beeRoutes.collectNow)).toMatchObject({ status: 409, body: { code: 'NO_HOLD_WORDS' } });
  });

  it('brings a voice note into the Inbox once, however often it runs', async () => {
    const { bee, collect, repo } = await setup();
    bee.notes = [voice('a', 'Write about landing zones. Start with the network.')];
    expect(await collect()).toMatchObject({ ran: true, counts: { saved: 1, held: 0 }, pending: 0 });
    bee.changed = ['a'];
    expect(await collect()).toMatchObject({ ran: true, counts: { saved: 0, updated: 0 } });
    const items = await repo.list({});
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      id: noteIdOf('voice', 'a'),
      type: 'note',
      inbox: true,
      title: 'Write about landing zones',
      body: 'Write about landing zones. Start with the network.',
      tags: ['bee', 'voice-note'],
      properties: { source: 'Bee voice note', recordedAt: '2026-12-23T04:26:40.000Z' },
      version: 1,
    });
    // The note is one the owner can save again from the page.
    expect(() => validateRecord(items[0])).not.toThrow();
  });

  it('keeps a voice note with a hold word out, and stores none of its words', async () => {
    const { bee, collect, inbox, store } = await setup();
    bee.notes = [voice('a', 'Acme wants the migration in spring.'), voice('b', 'Buy a new microphone.')];
    expect(await collect()).toMatchObject({ counts: { saved: 1, held: 1 } });
    expect(await inbox()).toEqual(['Buy a new microphone.']);
    expect(JSON.stringify([...store.docs.values()])).not.toContain('migration in spring');
    bee.changed = ['a'];
    expect(await collect()).toMatchObject({ counts: { saved: 0, held: 0 } });
  });

  it('follows an edit in Bee until the owner touches the note, and never copies a hold word in', async () => {
    const { bee, collect, inbox, repo } = await setup();
    bee.notes = [voice('a', 'First words.')];
    await collect();
    bee.changed = ['a'];
    bee.notes = [voice('a', 'Better words.')];
    expect(await collect()).toMatchObject({ counts: { updated: 1 } });
    expect(await inbox()).toEqual(['Better words.']);
    bee.notes = [voice('a', 'Better words for Acme.')];
    await collect();
    expect(await inbox()).toEqual(['Better words.']);
    const current = await repo.read(noteIdOf('voice', 'a'));
    await repo.commit({ ...validateRecord(current), body: 'The owner’s words.' }, { version: current.version, mutationId: 'owner-edit' });
    bee.notes = [voice('a', 'Yet more words.')];
    await collect();
    expect(await inbox()).toEqual(['The owner’s words.']);
  });

  it('lists the newest notes when Bee has forgotten the saved place', async () => {
    const { bee, collect, inbox } = await setup();
    await collect();
    bee.staleCursor = true;
    bee.notes = [voice('a', 'Made while the site was away.')];
    expect(await collect()).toMatchObject({ ran: true, counts: { saved: 1 } });
    expect(await inbox()).toHaveLength(1);
  });

  it('looks again at a note Bee is still writing down, and gives up after two days', async () => {
    const { bee, collect } = await setup();
    bee.notes = [voice('a', null, { state: 'PREPARING' })];
    expect(await collect({ now: () => START + 1000 })).toMatchObject({ pending: 1 });
    bee.notes = [voice('a', 'Ready now.')];
    expect(await collect({ now: () => START + 2000 })).toMatchObject({ pending: 0, counts: { saved: 1 } });
    bee.notes = [voice('b', null, { state: 'ANALYZING' })];
    bee.changed = ['b'];
    expect(await collect({ now: () => START + 72 * 3600000 })).toMatchObject({ pending: 0, counts: { saved: 0 } });
  });

  it('puts one unreadable note off and carries on with the ones behind it', async () => {
    const { bee, collect, inbox } = await setup();
    bee.notes = [voice('a', 'x'), voice('b', 'Second.')];
    const client = createBeeClient({
      token: 't',
      ...clientOptions({
        fetchImpl: async (address) =>
          address.endsWith('/journals/a') ? { ok: true, status: 200, headers: { get: () => null }, text: async () => 'not json' } : bee.fetchImpl(address),
      }),
    });
    expect(await collect({ client })).toMatchObject({ ran: true, pending: 1, counts: { saved: 1 } });
    expect(await inbox()).toEqual(['Second.']);
  });

  it('puts a note that Bee keeps failing on behind the others', async () => {
    const { bee, collect, inbox } = await setup();
    bee.notes = [voice('a', 'x'), voice('b', 'Second.')];
    const client = createBeeClient({
      token: 't',
      ...clientOptions({
        fetchImpl: async (address) =>
          address.endsWith('/journals/a') ? { ok: false, status: 500, headers: { get: () => null }, text: async () => '' } : bee.fetchImpl(address),
      }),
    });
    expect(await collect({ client })).toMatchObject({ ran: false, reason: 'BEE_HTTP_500', pending: 2 });
    expect(await collect({ client })).toMatchObject({ ran: false, pending: 1 });
    expect(await inbox()).toEqual(['Second.']);
  });

  it('keeps what is left for the next run when its time is up', async () => {
    const { bee, collect } = await setup();
    bee.notes = [voice('a', 'One.'), voice('b', 'Two.')];
    expect(await collect({ budgetMs: 0 })).toMatchObject({ ran: true, pending: 2, counts: { saved: 0 } });
    expect(await collect()).toMatchObject({ pending: 0, counts: { saved: 2 } });
  });

  it('remembers Bee’s refusal for the page, keeps its place, and clears it on the next good run', async () => {
    const { bee, collect, beeRoutes, send } = await setup();
    bee.refuse = 401;
    expect(await collect()).toMatchObject({ ran: false, reason: 'BEE_HTTP_401' });
    const seen = await send(beeRoutes.overview);
    expect(seen.body).toMatchObject({ connected: true, timerOn: true, lastSuccessAt: null, lastError: { code: 'BEE_HTTP_401' } });
    expect(seen.body.lastError.message).toMatch(/Make a new one and paste it/);
    bee.refuse = null;
    await collect();
    expect((await send(beeRoutes.overview)).body).toMatchObject({ lastError: null, holdWords: ['Acme'] });
  });

  it('says on Telegram once that Bee refuses the token, and again only after it worked in between', async () => {
    const { bee, collect } = await setup();
    const notify = vi.fn(async () => ({ sent: true }));
    bee.refuse = 401;
    await collect({ notify });
    await collect({ notify });
    bee.refuse = 500;
    await collect({ notify });
    bee.refuse = 401;
    await collect({ notify });
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify.mock.calls[0][0]).toMatchObject({ source: 'bee-token', message: expect.stringContaining('Integrations → Keys') });
    bee.refuse = null;
    await collect({ notify });
    bee.refuse = 403;
    notify.mockRejectedValueOnce(new Error('offline'));
    await collect({ notify });
    await collect({ notify });
    expect(notify).toHaveBeenCalledTimes(3);
  });

  it('lets one run at a time in, and takes over from one that died', async () => {
    const { collect, repo } = await setup();
    await repo.putInternal({ id: 'bee-state', type: 'bee-state', pending: [], cursor: null, runningUntil: Date.now() + LEASE_MS });
    expect(await collect()).toEqual({ ran: false, reason: 'busy' });
    expect(await collect({ now: () => Date.now() + LEASE_MS + 1 })).toMatchObject({ ran: true });
  });
});

describe('the waiting list', () => {
  it('shows finished conversations live, says which hold word is in one, and stores nothing', async () => {
    const { bee, beeRoutes, send, store } = await setup();
    bee.talks = [talk(1, 'A chat about lunch.'), talk(2, 'Acme planning.'), talk(3, 'Still going.', { end_time: null })];
    const before = store.docs.size;
    const { status, body, headers } = await send(beeRoutes.waiting);
    expect(status).toBe(200);
    expect(body.conversations).toEqual([
      { id: '1', startedAt: '2026-12-23T04:26:40.000Z', minutes: 10, summary: 'A chat about lunch.', holdWords: [] },
      { id: '2', startedAt: '2026-12-23T04:26:40.000Z', minutes: 10, summary: 'Acme planning.', holdWords: ['Acme'] },
    ]);
    expect(store.docs.size).toBe(before);
    expect(headers['Cache-Control']).toContain('no-store');
  });

  it('opens one with the speakers unnamed', async () => {
    const { bee, beeRoutes, send } = await setup();
    bee.talks = [talk(1, 'A chat about lunch.')];
    const { body } = await send(beeRoutes.conversation, { id: '1' });
    expect(body).toMatchObject({
      title: 'A chat about lunch',
      transcript: [
        { speaker: 'Speaker 1', text: 'Shall we start?' },
        { speaker: 'Speaker 2', text: 'Yes, with the diagram.' },
      ],
    });
    expect(JSON.stringify(body)).not.toContain('Alex');
  });

  it('keeps what the owner edited, and the transcript only when it is ticked', async () => {
    const { bee, beeRoutes, send, repo } = await setup();
    bee.talks = [talk(1, 'Bee’s summary.'), talk(2, 'Another.')];
    const keep = (id, body) => send(beeRoutes.decideConversation, { id, body: { action: 'keep', title: 'My title', mutationId: `keep-000${id}`, ...body } });
    expect(await keep('1', { summary: 'My words.' })).toMatchObject({ status: 200, body: { item: { title: 'My title', body: 'My words.', inbox: true } } });
    await keep('2', { summary: 'My words.', includeTranscript: true });
    const second = await repo.read(noteIdOf('talk', '2'));
    expect(second.body).toBe('My words.\n\n## Transcript\n\n**Speaker 1:** Shall we start?\n\n**Speaker 2:** Yes, with the diagram.');
    expect((await send(beeRoutes.waiting)).body.conversations).toEqual([]);
    // Pressed again after a lost answer: the same note, not a second one.
    expect(await keep('1', { summary: 'Other.', mutationId: 'keep-again' })).toMatchObject({ status: 200, body: { already: true, item: { body: 'My words.' } } });
    expect(await keep('1', { title: '' })).toMatchObject({ status: 400 });
    expect(await keep('1', { summary: '' })).toMatchObject({ status: 400 });
  });

  it('dismisses a conversation without its words, and can bring it back', async () => {
    const { bee, beeRoutes, send, store } = await setup();
    bee.talks = [talk(1, 'Nothing to keep.')];
    const decide = (action) => send(beeRoutes.decideConversation, { id: '1', body: { action } });
    expect((await decide('dismiss')).status).toBe(200);
    expect((await send(beeRoutes.waiting)).body.conversations).toEqual([]);
    expect(JSON.stringify([...store.docs.values()])).not.toContain('Nothing to keep');
    expect((await decide('restore')).status).toBe(200);
    expect((await send(beeRoutes.waiting)).body.conversations).toHaveLength(1);
    expect((await decide('restore')).status).toBe(409);
    expect((await decide('publish')).status).toBe(400);
  });

  it('shows a held voice note with its word, and Keep lets it in for good', async () => {
    const { bee, beeRoutes, send, collect, inbox, repo } = await setup();
    bee.notes = [voice('a', 'Acme said yes.'), voice('b', 'Acme said no.')];
    await collect();
    const { body } = await send(beeRoutes.waiting);
    expect(body.heldNotes.map((note) => [note.text, note.holdWords])).toEqual(
      expect.arrayContaining([
        ['Acme said yes.', ['Acme']],
        ['Acme said no.', ['Acme']],
      ]),
    );
    expect(body.moreHeld).toBe(false);
    const decide = (id, action) => send(beeRoutes.decideVoiceNote, { id, body: { action } });
    expect((await decide('a', 'keep')).status).toBe(200);
    expect((await decide('b', 'dismiss')).status).toBe(200);
    expect((await decide('c', 'keep')).status).toBe(409);
    expect((await send(beeRoutes.waiting)).body.heldNotes).toEqual([]);
    bee.notes = [voice('a', 'Acme said yes, twice.')];
    bee.changed = ['a', 'b'];
    await collect();
    expect(await inbox()).toEqual(['Acme said yes, twice.']);
    await decide('b', 'restore');
    expect((await repo.read(markIdOf('voice', 'b'))).decision).toBe('held');
    // Bee has forgotten it meanwhile, so it leaves the list by itself.
    expect((await send(beeRoutes.waiting)).body.heldNotes).toEqual([]);
    expect((await repo.read(markIdOf('voice', 'b'))).decision).toBe('gone');
  });
});

describe('a held note Bee cannot give right now', () => {
  it('shows without its text and leaves the rest of the list alone', async () => {
    const { bee, beeRoutes, send, collect } = await setup();
    bee.notes = [voice('a', 'Acme said yes.')];
    bee.talks = [talk(1, 'A chat about lunch.')];
    await collect();
    bee.notes = [{ id: 'a', broken: true }];
    const { status, body } = await send(beeRoutes.waiting);
    expect(status).toBe(200);
    expect(body.conversations).toHaveLength(1);
    expect(body.heldNotes).toMatchObject([{ id: 'a', text: '', unreadable: true }]);
  });
});

describe('deleting for good', () => {
  it('removes the note, its history and its search entry, and does not let Bee bring it back', async () => {
    const { bee, beeRoutes, send, collect, inbox, store, repo } = await setup();
    bee.notes = [voice('a', 'A private thought.')];
    await collect();
    const id = noteIdOf('voice', 'a');
    const current = await repo.read(id);
    await repo.commit({ ...validateRecord(current), body: 'A private thought, edited.' }, { version: 1, mutationId: 'owner-edit' });
    expect((await send(beeRoutes.eraseNote, { id })).status).toBe(200);
    expect(JSON.stringify([...store.docs.values()])).not.toContain('private thought');
    // All that is left is the event that tells Obsidian the id is gone.
    const left = [...store.docs.values()].filter((doc) => doc.recordId === id || doc.id === id);
    expect(left).toMatchObject([{ type: 'event', erased: true }]);
    bee.changed = ['a'];
    await collect();
    expect(await inbox()).toEqual([]);
    // Pressed twice: still fine.
    expect((await send(beeRoutes.eraseNote, { id })).status).toBe(200);
  });

  it('keeps a deleted conversation out of the list and refuses to save it again', async () => {
    const { bee, beeRoutes, send } = await setup();
    bee.talks = [talk(1, 'Said and done.')];
    const keep = () => send(beeRoutes.decideConversation, { id: '1', body: { action: 'keep', title: 'T', summary: 'S', mutationId: 'keep-0001' } });
    await keep();
    await send(beeRoutes.eraseNote, { id: noteIdOf('talk', '1') });
    expect((await send(beeRoutes.waiting)).body.conversations).toEqual([]);
    expect(await keep()).toMatchObject({ status: 409, body: { code: 'DECIDED' } });
  });

  it('lets the owner’s word stand when it comes while Bee is being asked', async () => {
    const { bee, beeRoutes, send, collect, inbox, repo } = await setup();
    const ask = bee.fetchImpl;
    const meanwhile = (work) => {
      const client = createBeeClient({
        token: 't',
        ...clientOptions({
          fetchImpl: async (address) => {
            if (address.endsWith('/journals/a')) await work();
            return ask(address);
          },
        }),
      });
      return collect({ client });
    };
    const id = noteIdOf('voice', 'a');
    bee.notes = [voice('a', 'Saved once.')];
    await collect();
    bee.changed = ['a'];
    bee.notes = [voice('a', 'Changed in Bee.')];
    await meanwhile(() => send(beeRoutes.eraseNote, { id }));
    expect(await inbox()).toEqual([]);
    expect((await repo.read(markIdOf('voice', 'a'))).decision).toBe('erased');
  });

  it('removes what it saved when the owner decides between the save and its mark', async () => {
    const { bee, collect, inbox, repo, store } = await setup();
    bee.notes = [voice('a', 'Acme, once held.')];
    await collect();
    bee.notes = [voice('a', 'No longer held.')];
    bee.changed = ['a'];
    const create = store.upsertDoc;
    // The index entry is written between the save and the mark: dismiss it right there.
    store.upsertDoc = async (container, doc) => {
      if (container === 'brain_search') {
        const old = await repo.read(markIdOf('voice', 'a'));
        await store.replaceDocIfMatch('brain_records', { ...old, decision: 'dismissed' });
      }
      return create(container, doc);
    };
    await collect();
    expect(await inbox()).toEqual([]);
    expect((await repo.read(markIdOf('voice', 'a'))).decision).toBe('dismissed');
  });

  it('only deletes notes that came from Bee', async () => {
    const { beeRoutes, send } = await setup();
    expect((await send(beeRoutes.eraseNote, { id: 'note-1' })).status).toBe(400);
    expect((await send(beeRoutes.eraseNote, { id: noteIdOf('voice', 'never') })).status).toBe(404);
  });
});

describe('who can see a Bee note', () => {
  const agent = { ...owner, actingFor: 'owner', agent: 'koda' };

  it('keeps an unfiled one from an agent key and from Obsidian, and gives it over once filed', async () => {
    const { bee, brainRoutes, send, collect, repo } = await setup();
    bee.notes = [voice('a', 'Only for me.')];
    await collect();
    const id = noteIdOf('voice', 'a');
    const as = brainRoutes(agent);
    const seen = async () => ({
      list: (await send(as.list)).body.items.length,
      get: (await send(as.get, { id })).status,
      history: (await send(as.history, { id })).status,
      search: (await send(as.search, { body: { q: 'only' } })).body.items.length,
      graph: (await send(as.graph)).body.nodes.length,
      sync: (await send(as.syncPull)).body.items.map((item) => (item.archived && !item.body ? 'absent' : item.body)).join(),
    });
    expect(await seen()).toEqual({ list: 0, get: 404, history: 404, search: 0, graph: 0, sync: 'absent' });
    // A save over it is refused without handing back what is there.
    const over = await send(as.save, { body: { item: { ...validateRecord(await repo.read(id)), body: 'x' }, version: 0, mutationId: 'agent-save' } });
    expect(over.status).toBe(404);
    expect(JSON.stringify(over.body)).not.toContain('Only for me');
    // The owner sees it all along.
    expect((await send(brainRoutes().get, { id })).status).toBe(200);

    const { body: before } = await send(as.syncPull);
    const current = await repo.read(id);
    await send(brainRoutes().save, { body: { item: { ...validateRecord(current), inbox: false }, version: 1, mutationId: 'file-it-1' } });
    expect(await seen()).toEqual({ list: 1, get: 200, history: 200, search: 1, graph: 1, sync: 'Only for me.' });
    // The plugin had moved past the first event; filing gives it a new one.
    expect((await send(as.syncPull, { query: `cursor=${before.cursor}` })).body.items.map((item) => item.id)).toEqual([id]);
  });

  it('keeps what a note said before it was filed from an agent key', async () => {
    const { bee, brainRoutes, send, collect, repo } = await setup();
    bee.notes = [voice('a', 'Alex Example wants a discount.')];
    await collect();
    const id = noteIdOf('voice', 'a');
    const filed = { ...validateRecord(await repo.read(id)), body: 'A client wants a discount.', inbox: false };
    await send(brainRoutes().save, { body: { item: filed, version: 1, mutationId: 'file-it-1' } });
    const seen = await send(brainRoutes(agent).history, { id });
    expect(seen.body.items.map((one) => one.result.body)).toEqual(['A client wants a discount.']);
    expect((await send(brainRoutes().history, { id })).body.items).toHaveLength(2);
  });

  it('holds a recovery copy of an Inbox Bee note too', async () => {
    const { bee, brainRoutes, beeRoutes, send, collect, store } = await setup();
    bee.notes = [voice('a', 'Only for me.')];
    await collect();
    const id = noteIdOf('voice', 'a');
    const copy = { id: 'copy-1', type: 'conflict', conflictOf: id, title: 'Recovery', body: 'Only for me, edited.', tags: [], links: [], collections: [], urls: [] };
    await send(brainRoutes().save, { body: { item: copy, version: 0, mutationId: 'copy-it-1' } });
    expect((await send(brainRoutes(agent).list)).body.items).toEqual([]);
    expect(JSON.stringify((await send(brainRoutes(agent).syncPull)).body)).not.toContain('Only for me');
    await send(beeRoutes.eraseNote, { id });
    expect(JSON.stringify([...store.docs.values()])).not.toContain('Only for me');
  });

  it('lets Obsidian’s sync go on after a note it has is deleted or taken back into the Inbox', async () => {
    const { bee, brainRoutes, beeRoutes, send, collect, repo } = await setup();
    bee.notes = [voice('a', 'Filed words.')];
    await collect();
    const id = noteIdOf('voice', 'a');
    const routes = brainRoutes();
    const save = async (changes, mutationId) => {
      const current = await repo.read(id);
      return send(routes.save, { body: { item: { ...validateRecord(current), ...changes }, version: current.version, mutationId } });
    };
    const filed = (await save({ inbox: false }, 'file-it-1')).body.item;
    const { cursor } = (await send(routes.syncPull)).body;
    const push = (version, mutationId) => send(routes.syncPush, { body: { item: { ...validateRecord(filed), body: 'From Obsidian.' }, version, mutationId } });
    const gone = { id, archived: true, body: '', version: 0 };

    await save({ inbox: true, body: 'Private again.' }, 'take-back-1');
    const refused = await push(filed.version, 'push-old-1');
    expect(refused).toMatchObject({ status: 412, body: { current: gone } });
    expect(JSON.stringify(refused.body)).not.toContain('Private again');
    expect((await send(routes.syncPull, { query: `cursor=${cursor}` })).body.items).toMatchObject([gone]);

    await send(beeRoutes.eraseNote, { id });
    expect((await send(routes.syncPull, { query: `cursor=${cursor}` })).body.items).toMatchObject([gone]);
    // Neither an old version nor a file taken back out of the trash brings it back.
    expect(await push(filed.version, 'push-old-2')).toMatchObject({ status: 412, body: { current: gone } });
    expect(await push(0, 'push-new-1')).toMatchObject({ status: 412, body: { current: gone } });
    expect(await repo.read(id)).toBe(null);
  });

  it('fills a page up again when held notes are left out of it', async () => {
    const { bee, brainRoutes, send, collect, repo } = await setup();
    for (let i = 0; i < 60; i++)
      await repo.commit(
        validateRecord({ id: `own-${i}`, type: 'note', title: `Own ${i}`, body: '', tags: [], links: [], collections: [], urls: [] }),
        { version: 0, mutationId: `own-note-${i}` },
      );
    bee.notes = Array.from({ length: 20 }, (_, i) => voice(`v${i}`, `Spoken ${i}`));
    await collect();
    const { body } = await send(brainRoutes(agent).list);
    expect(body.items).toHaveLength(50);
    expect(body.items.every((item) => item.id.startsWith('own-'))).toBe(true);
    const next = await send(brainRoutes(agent).list, { query: `after=${body.after}` });
    expect(next.body.items).toHaveLength(10);
  });

  it('answers nobody but the owner on the Bee routes', async () => {
    const { beeRoutes, send } = await setup({ user: { ...owner, oid: 'someone-else' } });
    for (const route of Object.values(beeRoutes)) expect((await send(route, { id: '1' })).status).toBe(404);
  });
});

describe('the settings and the small things', () => {
  it('saves hold words, and says when no token is set', async () => {
    const { beeRoutes, send } = await setup({ words: null, settings: { ...env, BEE_API_TOKEN: undefined } });
    expect((await send(beeRoutes.saveHoldWords, { body: { words: [' Contoso '] } })).body).toEqual({ holdWords: ['Contoso'] });
    expect((await send(beeRoutes.saveHoldWords, { body: { words: [] } })).status).toBe(400);
    expect((await send(beeRoutes.overview)).body).toMatchObject({ connected: false, holdWords: ['Contoso'], lastRunAt: null, pending: 0 });
    expect(await send(beeRoutes.waiting)).toMatchObject({ status: 409, body: { code: 'BEE_NO_TOKEN' } });
  });

  it('answers a Collect now with how it went', async () => {
    const { bee, beeRoutes, send, log } = await setup();
    bee.notes = [voice('a', 'Spoken just now.')];
    expect((await send(beeRoutes.collectNow)).body).toMatchObject({ ran: true, lastCounts: { saved: 1 } });
    bee.refuse = 500;
    expect((await send(beeRoutes.collectNow)).body).toMatchObject({ ran: false, lastError: { code: 'BEE_HTTP_500' } });
    expect(JSON.stringify(log.error.mock.calls)).not.toContain('Spoken');
  });

  it('makes a title from the first sentence, and cuts a transcript with a sentence that says so', () => {
    expect(titleOf('Short one! Then more.', 'x')).toBe('Short one!');
    expect(titleOf('', 'Voice note')).toBe('Voice note');
    expect(titleOf(`${'word '.repeat(40)}`, 'x')).toMatch(/^word( word)+…$/);
    const lines = Array.from({ length: 50 }, () => ({ speaker: 'Speaker 1', text: 'Some words here.' }));
    const cut = transcriptMarkdown(lines, 500);
    expect(Buffer.byteLength(cut)).toBeLessThanOrEqual(500);
    expect(cut).toMatch(/The transcript is cut here/);
    expect(transcriptMarkdown([], 500)).toBe('');
    expect(transcriptMarkdown(lines, 10)).toBe('');
  });
});
