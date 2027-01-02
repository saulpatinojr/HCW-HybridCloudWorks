/**
 * Deleting ticked records of the older article store (ADR 0064, step 3):
 * only for super_admin, only the version the check showed, safe to repeat,
 * an audit row before each, and nothing else touched.
 */
import { describe, expect, it, vi } from 'vitest';
import { memoryStore } from '../../../../test/memory-store.js';
import { matchPolicy } from '../../agent-content/admin-access.js';
import { DELETE_AT_ONCE, createOldArticlesDeleteHandler } from './delete.js';

const USER = { oid: 'example-owner', email: 'owner@example.com' };

function setup(count = 3) {
  const held = Object.fromEntries(Array.from({ length: count }, (_, at) => [`blogs/old-${at}`, { id: `old-${at}`, title: `Example ${at}` }]));
  const store = memoryStore({ ...held, 'content/new-1': { id: 'new-1', publishedBlogId: 'old-0' } });
  store.deleteDocIfMatch = vi.fn(async (container, id, etag) => {
    const doc = store.get(container, id);
    if (!doc) throw Object.assign(new Error('gone'), { code: 404 });
    if (doc._etag !== etag) throw Object.assign(new Error('moved'), { code: 412 });
    store.docs.delete(`${container}/${id}`);
  });
  const context = { invocationId: 'example', log: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const guard = { requireRole: vi.fn(async () => ({ user: USER })) };
  const send = async (body) => {
    const res = await createOldArticlesDeleteHandler({ guard, store })({ method: 'POST', headers: new Headers(), json: async () => body }, context);
    return { status: res.status, headers: res.headers, ...JSON.parse(res.body) };
  };
  const ticked = (...ids) => ({ records: ids.map((id) => ({ id, version: store.get('blogs', id)._etag })) });
  return { store, context, guard, send, ticked };
}

describe('deleting old records', () => {
  it('deletes the ones sent and no other, and writes a row for each', async () => {
    const { store, send, ticked } = setup();
    const answer = await send(ticked('old-0', 'old-2'));
    expect(answer).toMatchObject({ status: 200, ok: true, deleted: ['old-0', 'old-2'], changed: [], failed: [] });
    expect(answer.headers['Cache-Control']).toBe('private, no-store');
    expect([...store.docs.keys()]).toEqual(['blogs/old-1', 'content/new-1']);
    expect(store.audit).toHaveLength(2);
    expect(store.audit[0]).toMatchObject({ action: 'blog_deleted', userId: USER.oid, resource: 'blogs:old-0', details: { title: 'Example 0' } });
  });

  it('leaves a record that changed since the check, before or during the delete', async () => {
    const { store, send, ticked } = setup();
    const body = ticked('old-0', 'old-1');
    await store.upsertDoc('blogs', { id: 'old-0', title: 'Edited since' });
    store.deleteDocIfMatch.mockRejectedValueOnce(Object.assign(new Error('moved'), { code: 412 }));
    expect(await send(body)).toMatchObject({ deleted: [], changed: ['old-0', 'old-1'] });
    expect(store.audit.at(-1)).toMatchObject({ action: 'blog_not_deleted', resource: 'blogs:old-1', details: { outcome: 'not deleted: changed since' } });
    // The first row stays as it was: rows are only added.
    expect(store.audit[0]).toMatchObject({ action: 'blog_deleted', resource: 'blogs:old-1' });
    expect(store.audit[0].details).not.toHaveProperty('outcome');
    expect(new Set(store.audit.map((row) => row.id)).size).toBe(2);
  });

  it('can be sent again: what is gone counts as deleted, with no second row', async () => {
    const { store, send, ticked } = setup();
    const body = ticked('old-0');
    await send(body);
    expect(await send(body)).toMatchObject({ status: 200, deleted: ['old-0'] });
    expect(store.audit).toHaveLength(1);
  });

  it('deletes nothing when the audit row cannot be written', async () => {
    const { store, send, ticked } = setup();
    store.upsertDoc.mockRejectedValueOnce(Object.assign(new Error('down'), { code: 503 }));
    expect(await send(ticked('old-0'))).toMatchObject({ deleted: [], failed: ['old-0'] });
    expect(store.deleteDocIfMatch).not.toHaveBeenCalled();
  });

  it('adds a row when the database gave no answer to a delete', async () => {
    const { store, send, ticked } = setup();
    store.deleteDocIfMatch.mockRejectedValueOnce(Object.assign(new Error('lost'), { code: 503 }));
    expect(await send(ticked('old-0'))).toMatchObject({ failed: ['old-0'] });
    expect(store.audit.at(-1)).toMatchObject({ action: 'blog_not_deleted', details: { title: 'Example 0', outcome: 'not confirmed' } });
    expect(store.audit).toHaveLength(2);
  });

  it('goes on after one fails, and logs no id, title or message', async () => {
    const { store, context, send, ticked } = setup();
    store.fail('blogs', 'old-0', 'readDoc', Object.assign(new Error('Example secret text'), { code: 503 }));
    expect(await send(ticked('old-0', 'old-1'))).toMatchObject({ deleted: ['old-1'], failed: ['old-0'] });
    expect(JSON.stringify(context.warn.mock.calls)).not.toMatch(/old-0|Example/);
  });

  it.each([
    ['nothing', {}],
    ['an empty list', { records: [] }],
    ['no version', { records: [{ id: 'old-0' }] }],
    ['an empty id', { records: [{ id: '', version: 'v' }] }],
    ['the same record twice', { records: [{ id: 'old-0', version: 'v' }, { id: 'old-0', version: 'v' }] }],
    ['too many', { records: Array.from({ length: DELETE_AT_ONCE + 1 }, (_, at) => ({ id: `x${at}`, version: 'v' })) }],
  ])('refuses %s and deletes nothing', async (_what, body) => {
    const { store, send } = setup();
    expect(await send(body)).toMatchObject({ status: 400, code: 'records_invalid' });
    expect(store.readDoc).not.toHaveBeenCalled();
    expect(store.deleteDocIfMatch).not.toHaveBeenCalled();
  });

  it('asks for super_admin, and is on no list an agent key may call', async () => {
    const { store, guard } = setup();
    guard.requireRole.mockResolvedValue({ error: { status: 403 } });
    const answer = await createOldArticlesDeleteHandler({ guard, store })({}, {});
    expect(answer.status).toBe(403);
    expect(guard.requireRole).toHaveBeenCalledWith({}, 'super_admin');
    expect(store.readDoc).not.toHaveBeenCalled();
    expect(matchPolicy('POST', 'cms/old-articles/delete')).toBeNull();
  });
});
