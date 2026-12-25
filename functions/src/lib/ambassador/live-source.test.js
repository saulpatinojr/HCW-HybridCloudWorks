/**
 * A linked evidence row reads its record live (live-source.js): the record
 * owns its facts, the row owns the filing, nothing is written by a read,
 * and a save on a linked row cannot change what the record says.
 */
import { describe, it, expect, vi } from 'vitest';
import { createAmbassadorHandlers } from './handlers.js';
import { importedEvidenceId } from './record-once.js';
import { overlayLiveSource, isLinked, RECORD_OWNED } from './live-source.js';
import { readAmbassadorAttention } from './attention-read.js';
import { AGENT_USER, defaultCapabilities } from '../agent-content/keys.js';
import { sanitizeCertification } from '../snapshots-publish.js';

const NOW = new Date('2026-10-03T12:00:00.000Z');
const context = { log: vi.fn(), error: vi.fn() };
const parse = (res) => JSON.parse(res.body);

/** Containers in memory. A query on `ambassador` answers the kind asked for; on any other container, every record. */
function memStore(seed = {}) {
  const data = new Map(
    Object.entries(seed).map(([name, rows]) => [name, new Map(rows.map((r) => [r.id, r]))])
  );
  const table = (name) => data.get(name) || data.set(name, new Map()).get(name);
  return {
    data,
    queryDocs: vi.fn(async (name, _query, params) => {
      const rows = [...table(name).values()];
      const docType = params?.find((p) => p.name === '@docType')?.value;
      if (docType) return rows.filter((r) => r.docType === docType && !r.softDeletedAt);
      return name === 'ambassador' ? rows.filter((r) => r.docType === 'evidence') : rows;
    }),
    readDoc: vi.fn(async (name, id) => table(name).get(id) || null),
    createDoc: vi.fn(),
    upsertDoc: vi.fn(async (name, doc) => table(name).set(doc.id, doc) && doc),
    patchDoc: vi.fn(async (name, id, updates) => {
      const next = { ...table(name).get(id), ...updates };
      table(name).set(id, next);
      return next;
    }),
  };
}

const person = { oid: 'u1', email: 'owner@example.test' };
const guardFor = (user) => ({
  requireRole: vi.fn(async () => ({ user, role: 'editor', error: null })),
});
const handlers = (store, user = person) =>
  createAmbassadorHandlers({
    guard: guardFor(user),
    store,
    now: () => NOW,
    uuid: () => 'id-1',
    log: { error: vi.fn(), warn: vi.fn() },
  });
const request = ({ params = {}, body, query = {} } = {}) => ({
  query: { get: (k) => query[k] ?? null },
  params,
  headers: { get: () => null },
  json: async () => body,
});

const CERT_ROW = importedEvidenceId('certifications', 'cert-example');
const VAULT = { documentId: 'doc-1', attachmentId: 'att-1' };

/** One certification, one evidence row filed from it under its earlier name, and one row typed by hand. */
const seeded = (extra = {}) =>
  memStore({
    certifications: [
      {
        id: 'cert-example',
        name: 'Example Certification (renamed)',
        issueDate: '2026-03-02',
        code: 'EX-100',
        issuer: 'Example Issuer',
        verifyUrl: 'https://example.test/verify',
        evidence: [{ label: 'Transcript', url: 'https://example.test/transcript' }],
        evidenceFiles: [{ name: 'Score report', vault: VAULT }],
      },
    ],
    ambassador: [
      {
        id: CERT_ROW,
        docType: 'evidence',
        title: 'Example Certification',
        date: '2026-03-02',
        url: 'https://example.test/verify',
        technology: ['Old name'],
        description: 'Exam EX-099',
        notes: 'kept',
        programIds: ['program-example'],
        sourceModule: 'certifications',
        sourceId: 'cert-example',
        snapshot: {
          title: 'Example Certification',
          date: '2026-03-02',
          url: 'https://example.test/verify',
          capturedAt: '2026-04-01T00:00:00.000Z',
        },
      },
      {
        id: 'evidence-hand',
        docType: 'evidence',
        title: 'Typed by hand',
        date: '2026-05-05',
        sourceModule: 'manual',
        sourceId: null,
      },
    ],
    ...extra,
  });

const listed = async (store, user) => parse(await handlers(store, user).listEvidence(request(), context)).items;
const rowOf = (items, id) => items.find((item) => item.id === id);

describe('a linked row reads its record', () => {
  it('answers what the record says now, and writes nothing', async () => {
    const store = seeded();
    const row = rowOf(await listed(store), CERT_ROW);
    expect(row.title).toBe('Example Certification (renamed)');
    expect(row.description).toBe('Exam EX-100');
    expect(row.technology).toEqual(['Example Issuer']);
    // The filing is the row's own, and the snapshot is what was filed.
    expect(row.notes).toBe('kept');
    expect(row.programIds).toEqual(['program-example']);
    expect(row.snapshot.title).toBe('Example Certification');
    expect(row.source).toEqual({
      found: true,
      owned: ['title', 'date', 'url', 'technology', 'description'],
      changedSinceFiled: true,
      links: [{ label: 'Transcript', url: 'https://example.test/transcript' }],
      files: [{ name: 'Score report', vault: VAULT }],
    });
    expect(store.patchDoc).not.toHaveBeenCalled();
    expect(store.upsertDoc).not.toHaveBeenCalled();
    expect(store.data.get('ambassador').get(CERT_ROW).title).toBe('Example Certification');
  });

  it('says nothing changed when the record still reads as filed', async () => {
    const store = seeded();
    store.data.get('certifications').get('cert-example').name = 'Example Certification';
    expect(rowOf(await listed(store), CERT_ROW).source.changedSinceFiled).toBe(false);
  });

  it('leaves a row typed by hand exactly as stored', async () => {
    const store = seeded();
    const hand = rowOf(await listed(store), 'evidence-hand');
    expect(hand).toEqual(store.data.get('ambassador').get('evidence-hand'));
    expect(isLinked(hand)).toBe(false);
  });

  it('keeps the row as stored, marked not found, when the record is gone', async () => {
    const store = seeded();
    store.data.get('certifications').clear();
    const row = rowOf(await listed(store), CERT_ROW);
    expect(row.title).toBe('Example Certification');
    expect(row.source).toEqual({
      found: false,
      owned: [],
      changedSinceFiled: false,
      links: [],
      files: [],
    });
  });

  it('keeps the row\'s own value for a field the record has none for', async () => {
    const store = seeded();
    const cert = store.data.get('certifications').get('cert-example');
    delete cert.issueDate;
    delete cert.code;
    const row = rowOf(await listed(store), CERT_ROW);
    expect(row.date).toBe('2026-03-02');
    expect(row.description).toBe('Exam EX-099');
    expect(row.source.owned).toEqual(['title', 'url', 'technology']);
  });

  it('reads a record by id when the full list did not hold it', async () => {
    const store = seeded();
    const others = Array.from({ length: 500 }, (_, i) => ({ id: `other-${i}`, name: `Other ${i}` }));
    const all = store.queryDocs.getMockImplementation();
    store.queryDocs.mockImplementation(async (name, query, params) =>
      name === 'certifications' ? others : all(name, query, params)
    );
    const [row] = await overlayLiveSource({ store }, [store.data.get('ambassador').get(CERT_ROW)]);
    expect(row.source.found).toBe(true);
    expect(store.readDoc).toHaveBeenCalledWith('certifications', 'cert-example', 'cert-example');
  });

  it('holds a piece to its Page\'s rule: one that is no longer live reads as not found', async () => {
    const id = importedEvidenceId('content', 'piece-1');
    const store = memStore({
      content: [{ id: 'piece-1', Title: 'Example piece', Live: false }],
      ambassador: [
        { id, docType: 'evidence', title: 'Example piece', date: '2026-01-01', sourceModule: 'content', sourceId: 'piece-1' },
      ],
    });
    expect(rowOf(await listed(store), id).source.found).toBe(false);
  });

  it('answers the rows as stored, and logs, when a source cannot be read', async () => {
    const store = seeded();
    const all = store.queryDocs.getMockImplementation();
    store.queryDocs.mockImplementation(async (name, query, params) => {
      if (name === 'certifications') throw new Error('unreachable');
      return all(name, query, params);
    });
    const log = { warn: vi.fn() };
    const rows = [store.data.get('ambassador').get(CERT_ROW)];
    expect(await overlayLiveSource({ store, log }, rows)).toEqual(rows);
    expect(log.warn).toHaveBeenCalledTimes(1);
  });

  it('scores readiness on the record, not on the copy', async () => {
    const store = seeded({});
    store.data.get('ambassador').set('program-example', {
      id: 'program-example',
      docType: 'program',
      name: 'Example Program',
      enabled: true,
      requirements: [],
      criteria: [],
    });
    const spy = vi.spyOn(store, 'queryDocs');
    const res = await handlers(store).readiness(request({ params: { programId: 'program-example' } }), context);
    expect(res.status).toBe(200);
    expect(spy.mock.calls.some(([name]) => name === 'certifications')).toBe(true);
  });
});

describe('an agent key', () => {
  const withKey = (switches) =>
    seeded({
      admin_config: [
        { id: 'agent_content_key:koda', capabilities: { ...defaultCapabilities(), ...switches } },
      ],
    });

  it('gets the row as stored, with nothing of the record, when its switch for the record\'s Page is off', async () => {
    const store = withKey({ 'admin.spotlight': false });
    const row = rowOf(await listed(store, AGENT_USER), CERT_ROW);
    expect(row.title).toBe('Example Certification');
    expect(row.source).toBeUndefined();
    expect(store.queryDocs.mock.calls.some(([name]) => name === 'certifications')).toBe(false);
  });

  it('reads the record when that switch is on', async () => {
    const store = withKey({ 'admin.spotlight': true });
    const row = rowOf(await listed(store, AGENT_USER), CERT_ROW);
    expect(row.title).toBe('Example Certification (renamed)');
  });
});

describe('a save on a linked row', () => {
  const save = (store, body, id = CERT_ROW) =>
    handlers(store).patchEvidence(request({ params: { id }, body }), context);

  it('does not store the record\'s facts, and still stores the row\'s own', async () => {
    const store = seeded();
    const res = await save(store, {
      title: 'Typed over',
      date: '2020-01-01',
      technology: ['Typed'],
      notes: 'a new note',
    });
    const stored = store.data.get('ambassador').get(CERT_ROW);
    expect(stored.title).toBe('Example Certification');
    expect(stored.date).toBe('2026-03-02');
    expect(stored.technology).toEqual(['Old name']);
    expect(stored.notes).toBe('a new note');
    // The answer is the row as its record reads now.
    expect(parse(res).item.title).toBe('Example Certification (renamed)');
  });

  it('stores a field the record has no value for', async () => {
    const store = seeded();
    delete store.data.get('certifications').get('cert-example').issueDate;
    await save(store, { date: '2026-06-06' });
    expect(store.data.get('ambassador').get(CERT_ROW).date).toBe('2026-06-06');
  });

  it('stores everything when the record is gone, and on a row typed by hand', async () => {
    const store = seeded();
    await save(store, { title: 'Hand title' }, 'evidence-hand');
    expect(store.data.get('ambassador').get('evidence-hand').title).toBe('Hand title');
    store.data.get('certifications').clear();
    await save(store, { title: 'Kept after the record went' });
    expect(store.data.get('ambassador').get(CERT_ROW).title).toBe('Kept after the record went');
  });
});

describe('the dates the reminders read', () => {
  it('counts a linked row in the year its record names now', async () => {
    const store = seeded();
    // Filed with last year's date; the certification now names this year.
    store.data.get('ambassador').get(CERT_ROW).date = '2025-03-02';
    const seen = [];
    const all = store.queryDocs.getMockImplementation();
    store.queryDocs.mockImplementation(async (name, query, params) => {
      if (name !== 'ambassador') return all(name, query, params);
      if (/docType = 'evidence'/.test(query)) {
        seen.push(query);
        return [...store.data.get('ambassador').values()].filter((r) => r.docType === 'evidence');
      }
      return [];
    });
    await readAmbassadorAttention(store, '2026-10-03');
    expect(seen[0]).toMatch(/c\.sourceId/);
    expect(store.queryDocs.mock.calls.some(([name]) => name === 'certifications')).toBe(true);
  });
});

describe('what stays private', () => {
  it('names the five record-owned fields and no more', () => {
    expect(RECORD_OWNED).toEqual(['title', 'date', 'url', 'technology', 'description']);
  });

  it('a certification\'s documents never reach the public list', () => {
    const published = sanitizeCertification({
      id: 'cert-example',
      name: 'Example Certification',
      evidenceFiles: [{ name: 'Score report', vault: VAULT }],
    });
    expect(JSON.stringify(published)).not.toContain('Score report');
  });
});
