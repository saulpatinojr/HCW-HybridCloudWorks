/**
 * The list of relations a save stores (relations-save.js). What must hold:
 * a piece never names itself; a person's save is the list as sent; an agent
 * key (an API key an outside agent uses) is refused a source its switches
 * do not open, and that refusal is written down; a key's save keeps the
 * relations it was never shown; and the bound holds after that.
 */
import { describe, it, expect, vi } from 'vitest';
import { AGENT_USER } from '../agent-content/keys.js';
import { RELATIONS_MAX } from './relation-rules.js';
import {
  RELATION_SOURCE_REFUSED,
  relationsFromRequest,
  relationsToStore,
} from './relations-save.js';
import { PERSON, keyRecord, storeOf } from './relations.test-helper.js';

const WHERE = Object.freeze({ method: 'POST', route: 'updateContentItem' });
const LAB = { source: 'labs', id: 'example-lab' };
const CERT = { source: 'certifications', id: 'example-cert' };
const PIECE = { source: 'content', id: 'example-piece' };

const PIPELINE_ONLY = keyRecord({
  'admin.pipeline': true,
  'admin.spotlight': false,
  'admin.enhanced': false,
});

describe('a person’s save', () => {
  it('stores the list as sent, and reads nothing to do it', async () => {
    const store = storeOf();
    const out = await relationsToStore(
      { store },
      { user: PERSON, sent: [LAB, CERT], stored: [PIECE], ownId: 'piece-1', where: WHERE }
    );
    expect(out).toEqual({ value: [LAB, CERT] });
    expect(store.readDoc).not.toHaveBeenCalled();
    expect(store.queryDocs).not.toHaveBeenCalled();
  });

  it('never lets a piece name itself', async () => {
    const self = { source: 'content', id: 'piece-1' };
    const out = await relationsToStore(
      { store: storeOf() },
      { user: PERSON, sent: [self, LAB], ownId: 'piece-1', where: WHERE }
    );
    expect(out).toEqual({ value: [LAB] });
  });

  it('clears the list with null', async () => {
    const out = await relationsToStore(
      { store: storeOf() },
      { user: PERSON, sent: null, stored: [LAB], ownId: 'piece-1', where: WHERE }
    );
    expect(out).toEqual({ value: [] });
  });
});

describe('an agent key’s save', () => {
  it('is refused a source its switches do not open, and the refusal is written down', async () => {
    const auditDenial = vi.fn();
    const out = await relationsToStore(
      { store: storeOf({ record: PIPELINE_ONLY }), auditDenial },
      { user: AGENT_USER, sent: [PIECE, CERT], ownId: 'piece-1', where: WHERE }
    );
    expect(out).toEqual({ refusal: { status: 403, error: RELATION_SOURCE_REFUSED } });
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
    const out = await relationsToStore(
      { store: storeOf({ record: PIPELINE_ONLY }), auditDenial },
      { user: AGENT_USER, sent: [PIECE, design], ownId: 'piece-1', where: WHERE }
    );
    expect(out).toEqual({ value: [PIECE, design] });
    expect(auditDenial).not.toHaveBeenCalled();
  });

  it('keeps the relations the key was never shown', async () => {
    const out = await relationsToStore(
      { store: storeOf({ record: PIPELINE_ONLY }) },
      { user: AGENT_USER, sent: [PIECE], stored: [CERT, LAB, 'not a reference'], ownId: 'piece-1', where: WHERE }
    );
    expect(out).toEqual({ value: [PIECE, CERT, LAB] });
  });

  it('keeps them when the key clears the list too', async () => {
    const out = await relationsToStore(
      { store: storeOf({ record: PIPELINE_ONLY }) },
      { user: AGENT_USER, sent: null, stored: [CERT, PIECE], ownId: 'piece-1', where: WHERE }
    );
    expect(out).toEqual({ value: [CERT] });
  });

  it('is held to the bound once the hidden relations are counted', async () => {
    const stored = Array.from({ length: RELATIONS_MAX }, (_, i) => ({ source: 'labs', id: `example-lab-${i}` }));
    const out = await relationsToStore(
      { store: storeOf({ record: PIPELINE_ONLY }) },
      { user: AGENT_USER, sent: [PIECE], stored, ownId: 'piece-1', where: WHERE }
    );
    expect(out.refusal.status).toBe(400);
    expect(out.refusal.error).toContain(String(RELATIONS_MAX));
  });
});

describe('relationsFromRequest, for a create', () => {
  it('checks the shape first, then the rules', async () => {
    const deps = { store: storeOf() };
    const ok = await relationsFromRequest(deps, { user: PERSON, raw: [LAB, LAB, { source: 'nowhere', id: 'x' }], where: WHERE });
    expect(ok).toEqual({ value: [LAB] });
    const wrong = await relationsFromRequest(deps, { user: PERSON, raw: 'labs', where: WHERE });
    expect(wrong.refusal.status).toBe(400);
    expect(await relationsFromRequest(deps, { user: PERSON, raw: null, where: WHERE })).toEqual({ value: [] });
  });
});
