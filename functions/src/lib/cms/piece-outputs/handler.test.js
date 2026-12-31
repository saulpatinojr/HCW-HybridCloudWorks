/**
 * GET cms/content/{id}/outputs: who may call it, what it says when a place
 * cannot be read, how much it reads, and that it writes nothing.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { matchPolicy } from '../../agent-content/admin-access.js';
import { AGENT_KEYS } from '../../agent-content/agent-keys.js';
import { createPieceOutputsHandler } from './handler.js';
import { OUTPUT_READ_MS } from './read.js';
import { OUTPUT_READERS } from './readers.js';
import { CHECKLIST_IDS, OUTPUT_ROWS_MAX, OUTPUT_SOURCE_IDS } from './sources.js';

const PIECE = {
  id: 'piece-1',
  Title: 'Example piece',
  Summary: 'An example.',
  type: 'blog',
  topic: 'network',
  contentStatus: 'published',
  Live: true,
  publishedUrl: 'https://hybridcloudworks.com/azure/blog/network-example1',
};
const ADDRESS = PIECE.publishedUrl;

/** A store that answers each container's rows, or runs the function given for it. */
function fakeStore({ piece = PIECE, rows = {} } = {}) {
  return {
    readDoc: vi.fn(async (_container, id) => (piece?.id === id ? piece : null)),
    queryDocs: vi.fn(async (container) => {
      const found = rows[container];
      return typeof found === 'function' ? found() : found || [];
    }),
    patchDoc: vi.fn(),
    upsertDoc: vi.fn(),
    deleteDoc: vi.fn(),
  };
}

const PERSON = { oid: 'person-1' };

async function call(store, { user = PERSON, error = null, id = 'piece-1' } = {}) {
  const guard = { requireRole: vi.fn(async () => (error ? { error } : { user, role: 'editor' })) };
  const context = { error: vi.fn() };
  const response = await createPieceOutputsHandler({ guard, store })({ params: { id } }, context);
  return { response, body: response.body ? JSON.parse(response.body) : null, guard, context };
}

const sourceOf = (body, id) => body.sources.find((source) => source.id === id);
const stateOf = (body, id) => body.checklist.find((entry) => entry.id === id)?.state;

afterEach(() => vi.useRealTimers());

describe('who may read it', () => {
  it('asks for the editor role and reads nothing for anyone below it', async () => {
    const store = fakeStore();
    const { response, guard } = await call(store, { error: { status: 403, body: '{}' } });
    expect(response.status).toBe(403);
    expect(guard.requireRole).toHaveBeenCalledWith(expect.anything(), 'editor');
    expect(store.readDoc).not.toHaveBeenCalled();
  });

  it('refuses every agent key, in the route table and in the handler', async () => {
    expect(matchPolicy('GET', 'cms/content/piece-1/versions')).not.toBeNull();
    expect(matchPolicy('GET', 'cms/content/piece-1/outputs')).toBeNull();
    for (const { id } of Object.values(AGENT_KEYS)) {
      const store = fakeStore();
      const { response } = await call(store, { user: { authMethod: 'agent-key', agent: id } });
      expect(response.status, id).toBe(403);
      expect(store.readDoc, id).not.toHaveBeenCalled();
      expect(store.queryDocs, id).not.toHaveBeenCalled();
    }
  });
});

describe('the piece it is asked about', () => {
  it.each([[''], ['a/b'], ['a?b'], ['x'.repeat(256)]])('refuses an id no piece can have (%j)', async (id) => {
    const store = fakeStore();
    const { response } = await call(store, { id });
    expect(response.status).toBe(400);
    expect(store.readDoc).not.toHaveBeenCalled();
  });

  it('answers a missing piece with a code, which an older server cannot', async () => {
    const { response, body } = await call(fakeStore(), { id: 'other' });
    expect(response.status).toBe(404);
    expect(body.code).toBe('NOT_FOUND');
  });

  it('gives a failed read a fixed sentence, in the answer and in the log', async () => {
    const store = fakeStore();
    store.readDoc.mockRejectedValue(new Error('secret detail about piece-1'));
    const { response, context } = await call(store);
    expect(response.status).toBe(500);
    expect(response.body).not.toContain('secret detail');
    expect(JSON.stringify(context.error.mock.calls)).not.toContain('secret detail');
  });
});

describe('what links to the piece', () => {
  it('lists each place’s records, newest first, and writes nothing', async () => {
    const store = fakeStore({
      rows: {
        social_posts: [
          { id: 'post-1', caption: 'Older', status: 'published', createdAt: '2026-01-01' },
          { id: 'post-2', caption: 'Next', status: 'scheduled', scheduledAt: '2027-01-05' },
          { id: 'post-3', caption: 'Broken', status: 'scheduled', syncStatus: 'failed' },
        ],
        newsletters: [
          { id: 'issue-1', subject: 'Example issue', status: 'draft', savedAt: '2026-12-01' },
          { id: 'issue-1', subject: 'Example issue', status: 'draft', savedAt: '2026-12-01' },
        ],
        listen_and_learn_episodes: [
          { id: 'ch-1', title: 'Chapter', status: 'draft', provider: 'azure', examCode: 'EX-100' },
        ],
        content: [{ id: 'piece-2', Title: 'Another', contentStatus: 'drafting' }],
      },
    });
    const { response, body } = await call(store);
    expect(response.status).toBe(200);
    expect(response.headers['Cache-Control']).toBe('private, no-store');
    expect(body.sources.map((source) => source.id)).toEqual(OUTPUT_SOURCE_IDS);
    expect(sourceOf(body, 'social').rows.map((row) => [row.id, row.status])).toEqual([
      ['post-2', 'scheduled'],
      ['post-1', 'published'],
      ['post-3', 'failed'],
    ]);
    // Listed twice in one issue is still one issue.
    expect(sourceOf(body, 'newsletter').rows).toEqual([
      { id: 'issue-1', title: 'Example issue', status: 'draft', date: null, kept: true },
    ]);
    expect(sourceOf(body, 'lessons').rows[0]).toMatchObject({ provider: 'azure', examCode: 'EX-100' });
    expect(sourceOf(body, 'pieces').rows[0]).toMatchObject({ contentStatus: 'drafting', Live: false });
    expect(sourceOf(body, 'books')).toEqual({ id: 'books', read: true, rows: [], more: false });
    for (const write of ['patchDoc', 'upsertDoc', 'deleteDoc']) expect(store[write]).not.toHaveBeenCalled();
  });

  it('marks a place that failed as not read, never as empty, and still answers the rest', async () => {
    const store = fakeStore({
      rows: {
        social_posts: () => Promise.reject(new Error('secret detail')),
        podcast_transcripts: [{ id: 'tr-1', title: 'Episode', status: 'published' }],
      },
    });
    const { response, body } = await call(store);
    expect(response.status).toBe(200);
    expect(sourceOf(body, 'social')).toEqual({ id: 'social', read: false });
    expect(sourceOf(body, 'podcast').rows).toHaveLength(1);
    expect(stateOf(body, 'social')).toBe('unknown');
    expect(response.body).not.toContain('secret detail');
  });

  it('gives up on a place that does not answer in time', async () => {
    vi.useFakeTimers();
    const pending = call(fakeStore({ rows: { newsletters: () => new Promise(() => {}) } }));
    await vi.advanceTimersByTimeAsync(OUTPUT_READ_MS);
    const { body } = await pending;
    expect(sourceOf(body, 'newsletter')).toEqual({ id: 'newsletter', read: false });
    expect(sourceOf(body, 'social').read).toBe(true);
  });

  it('asks each container once, for a bounded number of records, by parameter', async () => {
    const store = fakeStore();
    await call(store);
    expect(store.queryDocs).toHaveBeenCalledTimes(OUTPUT_SOURCE_IDS.length);
    for (const [, query, parameters] of store.queryDocs.mock.calls) {
      expect(query).toMatch(new RegExp(`^SELECT TOP ${OUTPUT_ROWS_MAX + 1} c\\.id, `));
      expect(query).not.toContain('piece-1');
      expect(query).not.toMatch(/SELECT \*|transcript|sections,/);
      expect(parameters).toContainEqual({ name: '@id', value: 'piece-1' });
      // Every parameter the query names is given, and no other: Cosmos refuses the first.
      const named = new Set(query.match(/@\w+/g));
      expect(named).toEqual(new Set(parameters.map((parameter) => parameter.name)));
    }
  });

  it('says when a place holds more than it lists', async () => {
    const many = Array.from({ length: OUTPUT_ROWS_MAX + 1 }, (_, i) => ({ id: `image-${i}` }));
    const { body } = await call(fakeStore({ rows: { generated_content_images: many } }));
    expect(sourceOf(body, 'images').rows).toHaveLength(OUTPUT_ROWS_MAX);
    expect(sourceOf(body, 'images').more).toBe(true);
  });

  it('matches a newsletter by the piece’s address too, because the weekly build stores no id', async () => {
    const store = fakeStore();
    await call(store);
    const [, query, parameters] = store.queryDocs.mock.calls.find(([name]) => name === 'newsletters');
    expect(query).toContain('i.contentId = @id OR ARRAY_CONTAINS(@addresses, i.url)');
    expect(parameters).toContainEqual({ name: '@addresses', value: [ADDRESS] });
  });

  it('has a reader for every place on the list, and no other', () => {
    expect(Object.keys(OUTPUT_READERS)).toEqual([...OUTPUT_SOURCE_IDS]);
  });
});

describe('the packaging checklist', () => {
  const COVER = 'https://hybridcloudworks.com/cover.png';
  const checklistOf = async (piece, rows) => (await call(fakeStore({ piece, rows }))).body.checklist;

  it('names what a live piece still lacks', async () => {
    expect(await checklistOf(PIECE)).toEqual([
      { id: 'summary', state: 'done' },
      { id: 'cover', state: 'missing' },
      { id: 'address', state: 'done' },
      { id: 'audio', state: 'missing' },
      { id: 'social', state: 'missing' },
      { id: 'newsletter', state: 'missing' },
    ]);
  });

  it('ticks what the piece and the other places hold; a failed post does not count', async () => {
    const piece = {
      ...PIECE,
      heroImageUrl: COVER,
      articleAudio: { live: { id: '20261230120000abcdef' } },
    };
    const list = await checklistOf(piece, {
      social_posts: [{ id: 'post-1', status: 'failed' }],
      newsletters: [{ id: 'issue-1', status: 'sent' }],
    });
    const states = Object.fromEntries(list.map((entry) => [entry.id, entry.state]));
    expect(states).toMatchObject({ cover: 'done', audio: 'done', social: 'missing', newsletter: 'done' });
  });

  it('asks a piece that is not live only for what it can have now', async () => {
    const draft = { id: 'piece-1', contentStatus: 'drafting' };
    expect(await checklistOf(draft)).toEqual([
      { id: 'summary', state: 'missing' },
      { id: 'cover', state: 'missing' },
      { id: 'topic', state: 'missing' },
    ]);
  });

  it('does not ask for audio of a kind that is never read aloud', async () => {
    const list = await checklistOf({ ...PIECE, type: 'interview' });
    expect(list.map((entry) => entry.id)).not.toContain('audio');
  });

  it('uses only ids the browser’s copy names', async () => {
    const ids = [...(await checklistOf(PIECE)), ...(await checklistOf({ id: 'piece-1' }))].map(({ id }) => id);
    expect(new Set(ids)).toEqual(new Set(CHECKLIST_IDS));
  });
});
