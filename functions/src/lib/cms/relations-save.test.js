/**
 * The list of relations a save or a create stores (relations-save.js).
 * What must hold: a piece never names itself; a person's save is the list
 * as sent; an agent key (an API key an outside agent uses) is refused a
 * source its switches do not open, and that refusal is written down; a
 * key's save keeps the relations it was never shown and cannot count them;
 * the whole stored list has a ceiling; and a save of the list is written
 * only if the piece is still as it was read.
 */
import { describe, it, expect, vi } from 'vitest';
import { AGENT_USER } from '../agent-content/keys.js';
import { RELATIONS_MAX, RELATIONS_STORED_MAX } from './relation-rules.js';
import {
  RELATIONS_CHANGED,
  RELATION_SOURCE_REFUSED,
  RelationsChangedError,
  failedSaveAnswer,
  relationsForCreate,
  relationsForUpdate,
  writePiece,
} from './relations-save.js';
import { PERSON, keyRecord, storeOf } from './relations.test-helper.js';

const WHERE = Object.freeze({ method: 'POST', route: 'updateContentItem' });
const LAB = { source: 'labs', id: 'example-lab' };
const CERT = { source: 'certifications', id: 'example-cert' };
const PIECE = { source: 'content', id: 'example-piece' };
const labs = (count, prefix = 'example-lab') =>
  Array.from({ length: count }, (_, i) => ({ source: 'labs', id: `${prefix}-${i}` }));
const pieces = (count) => Array.from({ length: count }, (_, i) => ({ source: 'content', id: `example-piece-${i}` }));

const PIPELINE_ONLY = keyRecord({
  'admin.pipeline': true,
  'admin.spotlight': false,
  'admin.enhanced': false,
});

const refuse = (status, error) => ({ status, error });

/** One save of `sent` over a piece that stores `stored`: what the step answers, and the updates after it. */
async function update({ user = PERSON, sent, stored, record = null, auditDenial = null, etag = 'etag-1' }) {
  const updates = { relations: sent };
  const store = storeOf({ record });
  const target = { currentData: { id: 'piece-1', relations: stored, ...(etag ? { _etag: etag } : {}) } };
  const out = await relationsForUpdate(
    { store, auditDenial },
    { target, refuse, user, updates, ownId: 'piece-1', where: WHERE }
  );
  return { out, updates, store };
}

describe('a person’s save', () => {
  it('stores the list as sent, and reads nothing to do it', async () => {
    const { out, updates, store } = await update({ sent: [LAB, CERT, LAB], stored: [PIECE] });
    expect(out.error).toBeUndefined();
    expect(updates.relations).toEqual([LAB, CERT]);
    expect(store.readDoc).not.toHaveBeenCalled();
    expect(store.queryDocs).not.toHaveBeenCalled();
  });

  it('never lets a piece name itself, and clears the list with null', async () => {
    const self = { source: 'content', id: 'piece-1' };
    expect((await update({ sent: [self, LAB] })).updates.relations).toEqual([LAB]);
    expect((await update({ sent: null, stored: [LAB] })).updates.relations).toEqual([]);
  });

  it('is refused a value that is not a list, and more than a piece may name', async () => {
    expect((await update({ sent: 'labs' })).out.error.status).toBe(400);
    const tooMany = await update({ sent: labs(RELATIONS_MAX + 1) });
    expect(tooMany.out.error).toEqual({ status: 400, error: expect.stringContaining(String(RELATIONS_MAX)) });
    expect((await update({ sent: labs(RELATIONS_MAX) })).updates.relations).toHaveLength(RELATIONS_MAX);
  });
});

describe('an agent key’s save', () => {
  it('is refused a source its switches do not open, and the refusal is written down', async () => {
    const auditDenial = vi.fn();
    const { out } = await update({ user: AGENT_USER, record: PIPELINE_ONLY, sent: [PIECE, CERT], auditDenial });
    expect(out).toEqual({ error: { status: 403, error: RELATION_SOURCE_REFUSED } });
    expect(auditDenial).toHaveBeenCalledTimes(1);
    const row = auditDenial.mock.calls[0][0];
    expect(row).toMatchObject({
      kind: 'agent-content-denial',
      reason: 'section-off',
      section: 'admin.spotlight',
      route: 'updateContentItem',
    });
    // The row names the switch, never the record the key asked for.
    expect(JSON.stringify(row)).not.toContain('example-cert');
  });

  it('may name the sources its switches open', async () => {
    const auditDenial = vi.fn();
    const design = { source: 'designs', id: 'example:design' };
    const { updates } = await update({ user: AGENT_USER, record: PIPELINE_ONLY, sent: [PIECE, design], auditDenial });
    expect(updates.relations).toEqual([PIECE, design]);
    expect(auditDenial).not.toHaveBeenCalled();
  });

  it('keeps the relations the key was never shown, also when the key clears the list', async () => {
    const kept = await update({ user: AGENT_USER, record: PIPELINE_ONLY, sent: [PIECE], stored: [CERT, LAB, 'not a reference'] });
    expect(kept.updates.relations).toEqual([PIECE, CERT, LAB]);
    const cleared = await update({ user: AGENT_USER, record: PIPELINE_ONLY, sent: null, stored: [CERT, PIECE] });
    expect(cleared.updates.relations).toEqual([CERT]);
  });

  it('is counted over what it can see, so it cannot count the relations hidden from it', async () => {
    // The piece is "full" for a person: twenty hidden relations. The key is
    // answered exactly as it would be on a piece with none.
    const hidden = labs(RELATIONS_MAX);
    for (const count of [1, RELATIONS_MAX]) {
      const over = await update({ user: AGENT_USER, record: PIPELINE_ONLY, sent: pieces(count), stored: hidden });
      const empty = await update({ user: AGENT_USER, record: PIPELINE_ONLY, sent: pieces(count), stored: [] });
      expect(over.out.error, String(count)).toBeUndefined();
      expect(empty.out.error, String(count)).toBeUndefined();
      expect(over.updates.relations).toHaveLength(count + RELATIONS_MAX);
    }
    // One more than it may see is refused the same on both pieces.
    const sent = pieces(RELATIONS_MAX + 1);
    const a = await update({ user: AGENT_USER, record: PIPELINE_ONLY, sent, stored: hidden });
    const b = await update({ user: AGENT_USER, record: PIPELINE_ONLY, sent, stored: [] });
    expect(a.out).toEqual(b.out);
  });

  it('cannot take the whole stored list past its ceiling', async () => {
    // Possible only when other callers filled sources hidden from this key.
    const hidden = [...labs(RELATIONS_MAX), ...labs(RELATIONS_MAX - 1, 'another-lab')];
    const fits = await update({ user: AGENT_USER, record: PIPELINE_ONLY, sent: [PIECE], stored: hidden });
    expect(fits.updates.relations).toHaveLength(RELATIONS_STORED_MAX);
    const over = await update({ user: AGENT_USER, record: PIPELINE_ONLY, sent: pieces(2), stored: hidden });
    expect(over.out.error.status).toBe(400);
    // The sentence gives no count.
    expect(over.out.error.error).not.toMatch(/\d/);
  });
});

describe('the guarded write', () => {
  it('carries the version the piece was read at, only when the save names the list', async () => {
    const named = await update({ sent: [LAB], stored: [] });
    expect(named.out.writeArgs).toEqual([{ ifMatch: 'etag-1' }]);
    const store = storeOf();
    const target = { currentData: { id: 'piece-1', _etag: 'etag-1' } };
    const other = await relationsForUpdate(
      { store },
      { target, refuse, user: PERSON, updates: { Title: 'A new title' }, ownId: 'piece-1', where: WHERE }
    );
    expect(other.writeArgs).toEqual([]);
    expect(other.currentData).toBe(target.currentData);
  });

  it('passes a read that already refused straight through', async () => {
    const target = { error: { status: 404 } };
    const out = await relationsForUpdate(
      { store: storeOf() },
      { target, refuse, user: PERSON, updates: { relations: [LAB] }, ownId: 'piece-1', where: WHERE }
    );
    expect(out.error).toBe(target.error);
  });

  it('writes with the version, and turns the database’s refusal into its own error', async () => {
    const patchDoc = vi.fn(async () => ({}));
    await writePiece({ patchDoc }, 'piece-1', { relations: [LAB] }, [{ ifMatch: 'etag-1' }]);
    expect(patchDoc).toHaveBeenCalledWith('content', 'piece-1', { relations: [LAB] }, { ifMatch: 'etag-1' });

    const changed = Object.assign(new Error('precondition failed'), { code: 412 });
    const refusing = { patchDoc: vi.fn(async () => Promise.reject(changed)) };
    await expect(writePiece(refusing, 'piece-1', {}, [{ ifMatch: 'etag-1' }])).rejects.toBeInstanceOf(
      RelationsChangedError
    );
  });

  it('writes an unguarded save exactly as before, and leaves its failures as they are', async () => {
    const patchDoc = vi.fn(async () => ({}));
    await writePiece({ patchDoc }, 'piece-1', { Title: 'x' }, []);
    expect(patchDoc).toHaveBeenCalledWith('content', 'piece-1', { Title: 'x' });
    const changed = Object.assign(new Error('precondition failed'), { code: 412 });
    const failing = { patchDoc: vi.fn(async () => Promise.reject(changed)) };
    await expect(writePiece(failing, 'piece-1', {}, [])).rejects.toBe(changed);
    const other = new Error('example failure');
    const broken = { patchDoc: vi.fn(async () => Promise.reject(other)) };
    await expect(writePiece(broken, 'piece-1', {}, [{ ifMatch: 'etag-1' }])).rejects.toBe(other);
  });

  it('answers a lost race with a fixed sentence, and anything else with the route’s own answer', () => {
    const otherwise = vi.fn(() => 'the route’s own answer');
    expect(failedSaveAnswer(new RelationsChangedError(), refuse, otherwise)).toEqual({
      status: 409,
      error: RELATIONS_CHANGED,
    });
    expect(otherwise).not.toHaveBeenCalled();
    expect(failedSaveAnswer(new Error('example failure'), refuse, otherwise)).toBe('the route’s own answer');
  });
});

describe('a create', () => {
  it('checks the shape first, then the rules, and passes other data through', async () => {
    const deps = { store: storeOf() };
    const ok = await relationsForCreate(deps, {
      user: PERSON,
      data: { Title: 'Example', relations: [LAB, LAB, { source: 'nowhere', id: 'x' }] },
      where: WHERE,
    });
    expect(ok).toEqual({ data: { Title: 'Example', relations: [LAB] } });
    const wrong = await relationsForCreate(deps, { user: PERSON, data: { relations: 'labs' }, where: WHERE });
    expect(wrong.refusal.status).toBe(400);
    const none = { Title: 'Example' };
    expect((await relationsForCreate(deps, { user: PERSON, data: none, where: WHERE })).data).toBe(none);
    const cleared = await relationsForCreate(deps, { user: PERSON, data: { relations: null }, where: WHERE });
    expect(cleared.data.relations).toEqual([]);
  });

  it('refuses an agent key a source its switches do not open', async () => {
    const out = await relationsForCreate(
      { store: storeOf({ record: PIPELINE_ONLY }) },
      { user: AGENT_USER, data: { relations: [CERT] }, where: WHERE }
    );
    expect(out.refusal).toEqual({ status: 403, error: RELATION_SOURCE_REFUSED });
  });
});
