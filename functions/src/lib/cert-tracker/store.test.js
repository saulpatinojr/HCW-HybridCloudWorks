/**
 * How Cert Tracker records are written (#2436, T2c): a stale save is
 * refused, and a part's change survives a lost race. Placeholder data only.
 */
import { describe, expect, it } from 'vitest';
import { memoryStore } from './memory-store.test-helper.js';
import { newRecord, recordId } from './model.js';
import {
  TrackerConflictError,
  TrackerNotFoundError,
  WRITE_ATTEMPTS,
  changeRecord,
  createRecord,
  deleteRecord,
  listQuery,
  readRecord,
  replaceRecord,
} from './store.js';

const ID = recordId('00000000-0000-4000-8000-000000000001');

async function seeded() {
  const store = memoryStore();
  const doc = newRecord({
    id: ID,
    fields: { kind: 'earn', name: 'Example Cloud Associate', status: 'holding', vouchers: [], study: { sparks: [] } },
    user: { oid: 'owner' },
    nowIso: '2026-12-29T00:00:00.000Z',
  });
  const stored = await createRecord(store, doc);
  return { store, stored };
}

describe('the record store', () => {
  it('reads a record by its id, and nothing for an id it did not make', async () => {
    const { store } = await seeded();
    expect((await readRecord(store, ID)).name).toBe('Example Cloud Associate');
    expect(await readRecord(store, 'not-a-record')).toBeNull();
  });

  it('refuses a save under a stale version stamp', async () => {
    const { store, stored } = await seeded();
    await replaceRecord(store, { ...stored, name: 'Example A' }, stored._etag);
    await expect(replaceRecord(store, { ...stored, name: 'Example B' }, stored._etag)).rejects.toBeInstanceOf(TrackerConflictError);
    expect((await readRecord(store, ID)).name).toBe('Example A');
  });

  it('refuses a delete under a stale version stamp, and says when the record is gone', async () => {
    const { store, stored } = await seeded();
    await expect(deleteRecord(store, ID, '"old"')).rejects.toBeInstanceOf(TrackerConflictError);
    await deleteRecord(store, ID, stored._etag);
    await expect(deleteRecord(store, ID, stored._etag)).rejects.toBeInstanceOf(TrackerNotFoundError);
  });

  it('re-applies a part change on a fresh read after a lost race', async () => {
    const { store } = await seeded();
    store.raceNext = 2;
    let runs = 0;
    const { doc, changed } = await changeRecord(store, ID, (current) => {
      runs += 1;
      return { doc: { ...current, notes: 'Example note' }, result: null };
    });
    expect(changed).toBe(true);
    expect(runs).toBe(3);
    expect(doc.notes).toBe('Example note');
  });

  it('gives up with a conflict after the last attempt', async () => {
    const { store } = await seeded();
    store.raceNext = WRITE_ATTEMPTS;
    await expect(changeRecord(store, ID, (c) => ({ doc: { ...c, notes: 'x' }, result: null }))).rejects.toBeInstanceOf(
      TrackerConflictError
    );
  });

  it('writes nothing when the change changes nothing', async () => {
    const { store } = await seeded();
    const before = store.replaceDocIfMatch.mock.calls.length;
    const { changed } = await changeRecord(store, ID, () => ({ doc: null, result: null }));
    expect(changed).toBe(false);
    expect(store.replaceDocIfMatch.mock.calls.length).toBe(before);
  });

  it('builds the list query from the fixed lists, as parameters only, without the sparks or notes', () => {
    const { query, params } = listQuery({ status: 'holding', kind: 'earn' });
    expect(query).toContain('c.status = @status AND c.kind = @kind');
    expect(params).toEqual([
      { name: '@status', value: 'holding' },
      { name: '@kind', value: 'earn' },
    ]);
    expect(query).not.toMatch(/sparks|c\.notes|contentHooks|changeLog/);
    expect(listQuery().query).not.toContain('WHERE');
  });
});
