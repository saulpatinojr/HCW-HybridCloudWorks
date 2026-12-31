/**
 * An admin answer names each related record as it is called today
 * (relations-live.js). What must hold: the live pieces named are read by
 * id and every other source once, and no source that is not named; nothing
 * written; the stored list is cleaned before it is answered; a record that
 * is gone says so; a source that fails leaves its references bare and the
 * answer whole; only a record's own list is touched; and an agent key (an
 * API key an outside agent uses) is neither shown nor read a source its
 * switches do not open.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect, vi } from 'vitest';
import { AGENT_USER } from '../agent-content/keys.js';
import { POINT_READS_MAX } from './relation-targets.js';
import {
  answerWithLiveRelations,
  hiddenRelationSources,
  withLiveRelations,
} from './relations-live.js';
import {
  CLOSED_LAB_REF,
  DESIGN_FACTS,
  DESIGN_REF,
  LIVE_PIECE,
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

/** A piece, as an admin route answers one: a record with an id of its own. */
const piece = (relations, id = 'piece-1') => ({ id, relations });

const containersListed = (store) => store.queryDocs.mock.calls.map(([container]) => container);
const pointReads = (store) => store.readDoc.mock.calls.map(([container, id]) => `${container}/${id}`);

describe('withLiveRelations', () => {
  it('names each related record from the record, and stores nothing', async () => {
    const store = storeOf();
    const out = await withLiveRelations(store, PERSON, { item: piece(REFS) });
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

  it('reads the live pieces named by id, each once, and lists no source that is not named', async () => {
    const store = storeOf();
    const items = [
      piece([{ source: 'content', id: 'piece-live' }], 'a'),
      piece([{ source: 'content', id: 'piece-live' }, OPEN_LAB_REF], 'b'),
      piece([{ source: 'content', id: 'piece-draft' }], 'c'),
    ];
    await withLiveRelations(store, PERSON, { items });
    expect(pointReads(store).sort()).toEqual(['content/piece-draft', 'content/piece-live']);
    // The labs and the designs are code, not database rows: they cost no read.
    expect(containersListed(store)).toEqual([]);
  });

  it('lists the live pieces once when an answer names more of them than are read one by one', async () => {
    const many = Array.from({ length: POINT_READS_MAX + 1 }, (_, index) =>
      piece([{ source: 'content', id: `piece-${index}` }], `holder-${index}`)
    );
    const store = storeOf();
    await withLiveRelations(store, PERSON, { items: [...many, piece([{ source: 'content', id: 'piece-live' }])] });
    expect(containersListed(store)).toEqual(['content']);
    expect(pointReads(store)).toEqual([]);
  });

  it('says a record is not there: gone, a draft, or a lab that is not open', async () => {
    const relations = [
      { source: 'content', id: 'piece-draft' },
      { source: 'content', id: 'piece-gone' },
      { source: 'certifications', id: 'cert-gone' },
      CLOSED_LAB_REF,
    ];
    const out = await withLiveRelations(storeOf(), PERSON, piece(relations));
    expect(out.relations).toEqual(relations.map((ref) => ({ ...ref, found: false })));
  });

  it('holds a live piece read by id to the rule the picker lists by', async () => {
    // A draft is in the database under its id, and is still not found.
    const out = await withLiveRelations(storeOf(), PERSON, piece([{ source: 'content', id: 'piece-draft' }]));
    expect(out.relations[0].found).toBe(false);
    const live = await withLiveRelations(storeOf(), PERSON, piece([{ source: 'content', id: LIVE_PIECE.id }]));
    expect(live.relations[0].found).toBe(true);
  });

  it('cleans what is stored before answering it', async () => {
    const stored = [
      { ...OPEN_LAB_REF, title: 'A stale copied name' },
      { ...OPEN_LAB_REF },
      { source: 'recordings', id: 'rec-1' },
      'not a reference',
    ];
    const out = await withLiveRelations(storeOf(), PERSON, piece(stored));
    expect(out.relations).toHaveLength(1);
    expect(out.relations[0].title).toBe(OPEN_LAB_FACTS.title);
  });

  it('leaves a source that fails bare, and still names the others', async () => {
    const store = storeOf({ failing: ['certifications'] });
    const out = await withLiveRelations(store, PERSON, piece(REFS.slice(0, 2)));
    expect(out.relations[0].found).toBe(true);
    expect(out.relations[1]).toEqual({ source: 'certifications', id: 'cert-shown' });
  });

  it('answers the same value when nothing in it is a list of relations', async () => {
    const store = storeOf();
    for (const value of [null, 'text', { item: { id: 'a' } }, piece(null), piece('x')]) {
      expect(await withLiveRelations(store, PERSON, value)).toBe(value);
    }
    expect(store.queryDocs).not.toHaveBeenCalled();
  });
});

describe('which lists are a piece’s own', () => {
  it('leaves a `relations` key alone when what holds it is not a record with an id', async () => {
    const store = storeOf();
    const wrapper = { success: true, relations: [OPEN_LAB_REF, 'anything'], settings: { relations: [DESIGN_REF] } };
    expect(await withLiveRelations(store, PERSON, wrapper)).toBe(wrapper);
    for (const holder of [{ id: '', relations: [OPEN_LAB_REF] }, { id: 7, relations: [OPEN_LAB_REF] }]) {
      expect(await withLiveRelations(store, PERSON, holder)).toBe(holder);
    }
    expect(store.readDoc).not.toHaveBeenCalled();
  });

  it('is the only field of that name the server writes or answers', () => {
    // Every admin answer passes through relations-live.js, so another field
    // called `relations` on a record would be rewritten as a piece's list.
    // The files below are the ones that may name it; a new one is added
    // here only after checking that it means a piece's related records.
    const MAY_NAME_IT = [
      'ambassador/import-readers.js',
      'cms/content-create.js',
      'cms/content-update-validation.js',
      'cms/content-update.js',
      'cms/content-writable-fields.js',
      'cms/piece-outputs/readers.js',
      'cms/relation-rules.js',
      'cms/relation-targets.js',
      'cms/relations-backlinks.js',
      'cms/relations-live.js',
      'cms/relations-public.js',
      'cms/relations-save.js',
      'page-links/origin-ref.js',
      'public-read-content.js',
      'public-reads.js',
      'record-sources/handlers.js',
    ];
    const lib = fileURLToPath(new URL('..', import.meta.url));
    const sources = readdirSync(lib, { recursive: true })
      .map((file) => String(file).replaceAll('\\', '/'))
      .filter((file) => file.endsWith('.js') && !/\.test(-helper)?\.js$/.test(file));
    const naming = sources.filter((file) => /\brelations\b/.test(readFileSync(join(lib, file), 'utf8')));
    expect(naming.sort()).toEqual(MAY_NAME_IT);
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
    const out = await withLiveRelations(store, AGENT_USER, { item: piece(REFS) });
    expect(out.item.relations.map((ref) => ref.source)).toEqual(['content', 'designs']);
    expect(JSON.stringify(out)).not.toContain('cert-shown');
    // The certifications were never read for this key: not listed, not read by id.
    expect(containersListed(store)).toEqual([]);
    expect(pointReads(store).filter((read) => !read.startsWith('admin_config/'))).toEqual(['content/piece-live']);
  });

  it('with no record at all is shown no relation', async () => {
    const store = storeOf({ record: null });
    const out = await withLiveRelations(store, AGENT_USER, piece(REFS));
    expect(out.relations).toEqual([]);
    expect(store.queryDocs).not.toHaveBeenCalled();
  });
});

describe('answerWithLiveRelations', () => {
  const answer = (body) => ({ status: 200, headers: {}, body: JSON.stringify(body) });

  it('rewrites a JSON answer that carries relations', async () => {
    const response = answer({ success: true, item: piece([OPEN_LAB_REF]) });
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
      store.readDoc = vi.fn(() => new Promise(() => {}));
      const pending = withLiveRelations(store, PERSON, piece([REFS[0]]));
      await vi.advanceTimersByTimeAsync(2000);
      expect((await pending).relations).toEqual([REFS[0]]);
    } finally {
      vi.useRealTimers();
    }
  });
});
