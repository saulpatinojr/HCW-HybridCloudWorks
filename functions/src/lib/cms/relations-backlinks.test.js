/**
 * Which published pieces say they cover a record (relations-backlinks.js).
 * What must hold: only pieces a visitor can open are answered, whatever the
 * database returns; a piece is answered only when its own list holds the
 * reference; and a reference that is not well formed reads nothing.
 */
import { describe, it, expect } from 'vitest';
import { LIVE_CONTENT_RELATED_QUERY } from '../ambassador/import-readers.js';
import { piecesRelatedTo } from './relations-backlinks.js';
import { DRAFT_PIECE, LIVE_PIECE, storeOf } from './relations.test-helper.js';

const LAB = { source: 'labs', id: 'example-lab' };
const names = (piece, ...refs) => ({ ...piece, relations: refs });

describe('piecesRelatedTo', () => {
  it('answers the live pieces that name the record, newest first, as picker rows', async () => {
    const older = names({ ...LIVE_PIECE, id: 'piece-older', publishedAt: '2026-01-05' }, LAB);
    const newer = names({ ...LIVE_PIECE, id: 'piece-newer', publishedAt: '2026-03-09' }, LAB);
    const store = storeOf({ rows: { content: [older, newer] } });
    const rows = await piecesRelatedTo(store, LAB);
    expect(rows.map((row) => row.id)).toEqual(['piece-newer', 'piece-older']);
    expect(Object.keys(rows[0]).sort()).toEqual(['date', 'id', 'technology', 'title', 'url']);
  });

  it('asks for the live pieces whose list holds the reference', async () => {
    const store = storeOf({ rows: { content: [] } });
    await piecesRelatedTo(store, { ...LAB, title: 'ignored' });
    expect(store.queryDocs).toHaveBeenCalledWith('content', LIVE_CONTENT_RELATED_QUERY, [
      { name: '@ref', value: LAB },
    ]);
    expect(LIVE_CONTENT_RELATED_QUERY).toContain('ARRAY_CONTAINS(c.relations, @ref, true)');
  });

  it('holds every row to the rules again, whatever the database returned', async () => {
    const rows = [
      names(DRAFT_PIECE, LAB),
      names({ ...LIVE_PIECE, id: 'piece-other' }, { source: 'labs', id: 'another-lab' }),
      { ...LIVE_PIECE, id: 'piece-none' },
      names({ ...LIVE_PIECE, id: 'piece-yes' }, LAB),
    ];
    const answered = await piecesRelatedTo(storeOf({ rows: { content: rows } }), LAB);
    expect(answered.map((row) => row.id)).toEqual(['piece-yes']);
  });

  it('answers null, and reads nothing, for a reference that is not well formed', async () => {
    const store = storeOf();
    for (const ref of [null, {}, { source: 'recordings', id: 'rec-1' }, { source: 'labs', id: '' }]) {
      expect(await piecesRelatedTo(store, ref)).toBeNull();
    }
    expect(store.queryDocs).not.toHaveBeenCalled();
  });
});
