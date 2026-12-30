/**
 * An admin answer names each related record as it is called today
 * (relations-live.js). What must hold: one read for each source named and
 * none for any other; nothing written; the stored list is cleaned before it
 * is answered; a record that is gone says so; a source that fails leaves
 * its references bare and the answer whole; and an agent key (an API key an
 * outside agent uses) is neither shown nor read a source its switches do
 * not open.
 */
import { describe, it, expect, vi } from 'vitest';
import { AGENT_USER } from '../agent-content/keys.js';
import {
  answerWithLiveRelations,
  hiddenRelationSources,
  withLiveRelations,
} from './relations-live.js';
import {
  CLOSED_LAB_REF,
  DESIGN_FACTS,
  DESIGN_REF,
  OPEN_LAB_FACTS,
  OPEN_LAB_REF,
  PERSON,
  keyRecord,
  storeOf,
} from './relations.test-helper.js';

const REFS = [
  { source: 'content', id: 'piece-live' },
  { source: 'certifications', id: 'cert-shown' },
  OPEN_LAB_REF,
  DESIGN_REF,
];

const containersRead = (store) => store.queryDocs.mock.calls.map(([container]) => container);

describe('withLiveRelations', () => {
  it('names each related record from the record, and stores nothing', async () => {
    const store = storeOf();
    const out = await withLiveRelations(store, PERSON, { item: { id: 'piece-1', relations: REFS } });
    expect(out.item.relations).toEqual([
      {
        source: 'content',
        id: 'piece-live',
        title: 'Example live piece',
        url: 'https://hybridcloudworks.com/azure/blog/example-live-piece',
        found: true,
      },
      {
        source: 'certifications',
        id: 'cert-shown',
        title: 'Example Certification',
        url: 'https://example.com/verify/shown',
        found: true,
      },
      { ...OPEN_LAB_REF, ...OPEN_LAB_FACTS, found: true },
      { ...DESIGN_REF, ...DESIGN_FACTS, found: true },
    ]);
    expect(Object.keys(store)).toEqual(['queryDocs', 'readDoc']);
  });

  it('reads each source once however many pieces name it, and no source that is not named', async () => {
    const store = storeOf();
    const items = [
      { id: 'a', relations: [{ source: 'content', id: 'piece-live' }] },
      { id: 'b', relations: [{ source: 'content', id: 'piece-live' }, { source: 'labs', id: 'x' }] },
      { id: 'c', relations: [{ source: 'content', id: 'piece-draft' }] },
    ];
    await withLiveRelations(store, PERSON, { items });
    // The labs and the designs are code, not database rows: they cost no read.
    expect(containersRead(store)).toEqual(['content']);
  });

  it('says a record is not there: gone, a draft, or a lab that is not open', async () => {
    const relations = [
      { source: 'content', id: 'piece-draft' },
      { source: 'certifications', id: 'cert-gone' },
      CLOSED_LAB_REF,
    ];
    const out = await withLiveRelations(storeOf(), PERSON, { relations });
    expect(out.relations).toEqual(relations.map((ref) => ({ ...ref, found: false })));
  });

  it('cleans what is stored before answering it', async () => {
    const stored = [
      { ...OPEN_LAB_REF, title: 'A stale copied name' },
      { ...OPEN_LAB_REF },
      { source: 'recordings', id: 'rec-1' },
      'not a reference',
    ];
    const out = await withLiveRelations(storeOf(), PERSON, { relations: stored });
    expect(out.relations).toHaveLength(1);
    expect(out.relations[0].title).toBe(OPEN_LAB_FACTS.title);
  });

  it('leaves a source that fails bare, and still names the others', async () => {
    const store = storeOf({ failing: ['certifications'] });
    const out = await withLiveRelations(store, PERSON, { relations: REFS.slice(0, 2) });
    expect(out.relations[0].found).toBe(true);
    expect(out.relations[1]).toEqual({ source: 'certifications', id: 'cert-shown' });
  });

  it('answers the same value when nothing in it is a list of relations', async () => {
    const store = storeOf();
    for (const value of [null, 'text', { item: { id: 'a' } }, { relations: null }, { relations: 'x' }]) {
      expect(await withLiveRelations(store, PERSON, value)).toBe(value);
    }
    expect(store.queryDocs).not.toHaveBeenCalled();
  });
});

describe('an agent key', () => {
  it('is hidden every source whose switch is off, by its own record', async () => {
    const all = ['content', 'designs', 'labs', 'certifications', 'speaking'];
    expect(await hiddenRelationSources(storeOf(), PERSON)).toEqual([]);
    expect(await hiddenRelationSources(storeOf({ record: null }), AGENT_USER)).toEqual(all);
    const pipelineOnly = keyRecord({ 'admin.pipeline': true, 'admin.spotlight': false, 'admin.enhanced': false });
    expect(await hiddenRelationSources(storeOf({ record: pipelineOnly }), AGENT_USER)).toEqual([
      'labs',
      'certifications',
      'speaking',
    ]);
  });

  it('is not shown, and is not read, a related record on a Page its switches do not open', async () => {
    const record = keyRecord({ 'admin.pipeline': true, 'admin.spotlight': false, 'admin.enhanced': false });
    const store = storeOf({ record });
    const out = await withLiveRelations(store, AGENT_USER, { item: { relations: REFS } });
    expect(out.item.relations.map((ref) => ref.source)).toEqual(['content', 'designs']);
    expect(JSON.stringify(out)).not.toContain('cert-shown');
    // The certifications were never read for this key.
    expect(containersRead(store)).toEqual(['content']);
  });

  it('with no record at all is shown no relation', async () => {
    const store = storeOf({ record: null });
    const out = await withLiveRelations(store, AGENT_USER, { relations: REFS });
    expect(out.relations).toEqual([]);
    expect(store.queryDocs).not.toHaveBeenCalled();
  });
});

describe('answerWithLiveRelations', () => {
  const answer = (body) => ({ status: 200, headers: {}, body: JSON.stringify(body) });

  it('rewrites a JSON answer that carries relations', async () => {
    const response = answer({ success: true, item: { relations: [REFS[2]] } });
    const out = await answerWithLiveRelations(storeOf(), PERSON, response);
    expect(JSON.parse(out.body).item.relations[0].found).toBe(true);
    expect(out.status).toBe(200);
  });

  it('returns any other answer as it is, without reading anything', async () => {
    const store = storeOf();
    const plain = answer({ success: true, item: { id: 'a' } });
    expect(await answerWithLiveRelations(store, PERSON, plain)).toBe(plain);
    const notJson = { status: 200, body: 'not json, but it says "relations"' };
    expect(await answerWithLiveRelations(store, PERSON, notJson)).toBe(notJson);
    expect(await answerWithLiveRelations(store, PERSON, { status: 204 })).toEqual({ status: 204 });
    expect(store.queryDocs).not.toHaveBeenCalled();
  });

  it('never holds an answer for a source that does not answer', async () => {
    vi.useFakeTimers();
    try {
      const store = storeOf();
      store.queryDocs = vi.fn(() => new Promise(() => {}));
      const pending = withLiveRelations(store, PERSON, { relations: [REFS[0]] });
      await vi.advanceTimersByTimeAsync(2000);
      expect((await pending).relations).toEqual([REFS[0]]);
    } finally {
      vi.useRealTimers();
    }
  });
});
