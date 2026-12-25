/**
 * A linked evidence row reads its record live (live-source.js): the record
 * owns its facts, the row owns the filing, nothing is written by a read,
 * and a save on a linked row cannot change what the record says.
 */
import { describe, it, expect, vi } from 'vitest';
import { createAmbassadorHandlers } from './handlers.js';
import { importedEvidenceId } from './record-once.js';
import { overlayLiveSource, isLinked, RECORD_OWNED } from './live-source.js';
import { evidenceThisYear } from './attention-read.js';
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

  /** `count` rows, each linked to its own made-up certification that is not stored. */
  const manyRows = (count) =>
    Array.from({ length: count }, (_, i) => ({
      id: `evidence-many-${i}`,
      docType: 'evidence',
      title: `Many ${i}`,
      sourceModule: 'certifications',
      sourceId: `cert-many-${i}`,
    }));

  it('reads a few records one by one, and many with one list', async () => {
    const store = seeded();
    const row = store.data.get('ambassador').get(CERT_ROW);
    await overlayLiveSource({ store }, [row]);
    expect(store.readDoc).toHaveBeenCalledWith('certifications', 'cert-example', 'cert-example');
    expect(store.queryDocs).not.toHaveBeenCalled();

    store.readDoc.mockClear();
    const [first] = await overlayLiveSource({ store }, [row, ...manyRows(6)]);
    expect(first.source.found).toBe(true);
    expect(store.queryDocs).toHaveBeenCalledTimes(1);
    expect(store.readDoc).not.toHaveBeenCalled();
  });

  it('reads a record by id when the full list did not hold it', async () => {
    const store = seeded();
    const others = Array.from({ length: 500 }, (_, i) => ({ id: `other-${i}`, name: `Other ${i}` }));
    store.queryDocs.mockImplementation(async () => others);
    const rows = [store.data.get('ambassador').get(CERT_ROW), ...manyRows(6)];
    const [row, missing] = await overlayLiveSource({ store }, rows);
    expect(row.source.found).toBe(true);
    expect(missing.source.found).toBe(false);
    expect(store.readDoc).toHaveBeenCalledWith('certifications', 'cert-example', 'cert-example');
  });

  it('gives the same row the same answer when it is listed twice, in order', async () => {
    const store = seeded();
    const row = store.data.get('ambassador').get(CERT_ROW);
    const hand = store.data.get('ambassador').get('evidence-hand');
    const [a, b, c] = await overlayLiveSource({ store }, [row, hand, row]);
    expect(a.title).toBe('Example Certification (renamed)');
    expect(b).toBe(hand);
    expect(c).toEqual(a);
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
    const read = store.readDoc.getMockImplementation();
    store.readDoc.mockImplementation(async (name, ...rest) => {
      if (name === 'certifications') throw new Error('unreachable');
      return read(name, ...rest);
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
    const res = await handlers(store).readiness(request({ params: { programId: 'program-example' } }), context);
    expect(res.status).toBe(200);
    expect(store.readDoc).toHaveBeenCalledWith('certifications', 'cert-example', 'cert-example');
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
    expect(store.readDoc.mock.calls.some(([name]) => name === 'certifications')).toBe(false);
    expect(store.queryDocs.mock.calls.some(([name]) => name === 'certifications')).toBe(false);
  });

  it('is not shown a live piece when its switch for that Page is off, whatever else is on', async () => {
    const id = importedEvidenceId('content', 'piece-1');
    const store = memStore({
      admin_config: [
        {
          id: 'agent_content_key:koda',
          capabilities: { ...defaultCapabilities(), 'admin.spotlight': true, 'admin.pipeline': false },
        },
      ],
      content: [{ id: 'piece-1', Title: 'Example piece (renamed)', Live: true }],
      ambassador: [
        { id, docType: 'evidence', title: 'Example piece', date: '2026-01-01', sourceModule: 'content', sourceId: 'piece-1' },
      ],
    });
    const row = rowOf(await listed(store, AGENT_USER), id);
    expect(row.title).toBe('Example piece');
    expect(row.source).toBeUndefined();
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

  it('names what it passed over, and writes nothing when nothing is left to save', async () => {
    const store = seeded();
    const res = parse(await save(store, { title: 'Typed over' }));
    expect(res).toMatchObject({ success: true, unchanged: true, passedOver: ['title'] });
    expect(res.item.title).toBe('Example Certification (renamed)');
    expect(store.patchDoc).not.toHaveBeenCalled();
    expect(store.upsertDoc).not.toHaveBeenCalled();
    const kept = parse(await save(store, { title: 'Typed over', notes: 'n' }));
    expect(kept.passedOver).toEqual(['title']);
    expect(kept.unchanged).toBeUndefined();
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
  const since = '2026-01-01';
  const linked = (date) => ({
    id: CERT_ROW,
    docType: 'evidence',
    date,
    sourceModule: 'certifications',
    sourceId: 'cert-example',
  });
  const ids = (rows) => rows.map((row) => row.id);

  it('counts a linked row in the year its record names now', async () => {
    // Filed with last year's date; the certification names this year.
    expect(ids(await evidenceThisYear(seeded(), [linked('2025-03-02')], since))).toEqual([CERT_ROW]);
  });

  it('leaves out a linked row whose record now names an earlier year', async () => {
    const store = seeded();
    store.data.get('certifications').get('cert-example').issueDate = '2024-03-02';
    expect(await evidenceThisYear(store, [linked('2026-03-02')], since)).toEqual([]);
  });

  it('reads a row typed by hand by its own date, as before', async () => {
    const hand = { id: 'evidence-hand', docType: 'evidence', date: '2026-05-05', sourceModule: 'manual' };
    const old = { ...hand, id: 'evidence-old', date: '2025-05-05' };
    expect(await evidenceThisYear(seeded(), [hand, old], since)).toEqual([hand]);
  });

  it('writes it down when a source could not be read, and counts the row as stored', async () => {
    const store = seeded();
    store.readDoc.mockRejectedValue(new Error('unreachable'));
    const log = { warn: vi.fn() };
    expect(ids(await evidenceThisYear(store, [linked('2026-03-02')], since, log))).toEqual([CERT_ROW]);
    expect(log.warn).toHaveBeenCalledTimes(1);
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
      display: true,
      evidenceFiles: [{ name: 'Score report', vault: VAULT }],
    });
    // Published at all (a certification that is not shown answers null, which would prove nothing).
    expect(published).toMatchObject({ name: 'Example Certification' });
    expect(published).not.toHaveProperty('evidenceFiles');
    expect(JSON.stringify(published)).not.toContain('Score report');
  });
});
