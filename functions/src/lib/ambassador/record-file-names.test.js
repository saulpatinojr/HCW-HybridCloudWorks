/**
 * The documents a linked evidence row shows from its record carry the name
 * each has today (record-file-names.js, doc-vault/current-names.js): one
 * read for a whole answer, the kept name whenever the current one cannot be
 * read or may not be shown, and nothing written.
 */
import { describe, it, expect, vi } from 'vitest';
import { createAmbassadorHandlers } from './handlers.js';
import { importedEvidenceId } from './record-once.js';
import { mayReadCurrentNames, withCurrentFileNames } from './record-file-names.js';
import {
  MAX_NAMED_DOCUMENTS,
  TITLES_BY_ID_QUERY,
  currentTitles,
} from '../doc-vault/current-names.js';
import { AGENT_USER, defaultCapabilities } from '../agent-content/keys.js';
import { evaluatePredicate } from '../../../test/cosmos-predicate.js';

const NOW = new Date('2026-10-03T12:00:00.000Z');
const context = { log: vi.fn(), error: vi.fn() };
const parse = (res) => JSON.parse(res.body);

const VAULT = 'doc_vault';
const TEXT_REF = { documentId: 'letter-1' };
const FILE_REF = { documentId: 'doc-1', attachmentId: 'att-1' };
const CERT_ROW = importedEvidenceId('certifications', 'cert-example');

const letter = (extra = {}) => ({
  id: 'letter-1',
  docType: 'document',
  title: 'Cover letter (final)',
  category: 'PRIVATE-FOLDER-NAME',
  tags: ['private-tag'],
  body: 'private text',
  ...extra,
});

/** Containers in memory. `vaultFails` makes every query on the vault throw. */
function memStore(seed = {}, { vaultFails = false } = {}) {
  const data = new Map(
    Object.entries(seed).map(([name, rows]) => [name, new Map(rows.map((r) => [r.id, r]))])
  );
  const table = (name) => data.get(name) || data.set(name, new Map()).get(name);
  return {
    data,
    queryDocs: vi.fn(async (name, _query, params) => {
      if (name === VAULT && vaultFails) {
        throw Object.assign(new Error('letter-1 Cover letter (final)'), { code: 503 });
      }
      const rows = [...table(name).values()];
      const docType = params?.find((p) => p.name === '@docType')?.value;
      if (docType) return rows.filter((r) => r.docType === docType);
      return name === 'ambassador' ? rows.filter((r) => r.docType === 'evidence') : rows;
    }),
    readDoc: vi.fn(async (name, id) => table(name).get(id) || null),
    createDoc: vi.fn(),
    upsertDoc: vi.fn(),
    patchDoc: vi.fn(),
  };
}

const seeded = (vault = [letter()], options) =>
  memStore(
    {
      certifications: [
        {
          id: 'cert-example',
          name: 'Example Certification',
          issueDate: '2026-03-02',
          evidenceFiles: [
            { name: 'Cover letter (draft)', vault: TEXT_REF },
            { name: 'score-report.pdf', vault: FILE_REF },
          ],
        },
      ],
      ambassador: [
        {
          id: CERT_ROW,
          docType: 'evidence',
          title: 'Example Certification',
          date: '2026-03-02',
          sourceModule: 'certifications',
          sourceId: 'cert-example',
          snapshot: { title: 'Example Certification', date: '2026-03-02', url: null },
        },
        { id: 'evidence-hand', docType: 'evidence', title: 'Typed by hand', date: '2026-05-05' },
      ],
      [VAULT]: vault,
    },
    options
  );

const person = { oid: 'u1', email: 'owner@example.test' };
const log = () => ({ error: vi.fn(), warn: vi.fn() });
const handlers = (store, { user = person, role = 'publisher', logger = log() } = {}) =>
  createAmbassadorHandlers({
    guard: { requireRole: vi.fn(async () => ({ user, role, error: null })) },
    store,
    now: () => NOW,
    uuid: () => 'id-1',
    log: logger,
  });
const request = () => ({
  query: { get: () => null },
  params: {},
  headers: { get: () => null },
  json: async () => ({}),
});
const filesListed = async (store, options) => {
  const { items } = parse(await handlers(store, options).listEvidence(request(), context));
  return items.find((item) => item.id === CERT_ROW).source?.files;
};
const vaultReads = (store) => store.queryDocs.mock.calls.filter(([name]) => name === VAULT);

const KEPT = [
  { name: 'Cover letter (draft)', vault: TEXT_REF },
  { name: 'score-report.pdf', vault: FILE_REF },
];

describe("a record's documents are answered under the name each has today", () => {
  it('reads a text document’s title in one query, and leaves a stored file as kept', async () => {
    const store = seeded();
    expect(await filesListed(store)).toEqual([
      { name: 'Cover letter (final)', vault: TEXT_REF },
      { name: 'score-report.pdf', vault: FILE_REF },
    ]);
    const reads = vaultReads(store);
    expect(reads).toHaveLength(1);
    expect(reads[0][1]).toBe(TITLES_BY_ID_QUERY);
    // Only the text document is asked for: a stored file cannot be renamed.
    expect(reads[0][2]).toEqual([
      { name: '@docType', value: 'document' },
      { name: '@ids', value: ['letter-1'] },
    ]);
    expect(store.readDoc.mock.calls.some(([name]) => name === VAULT)).toBe(false);
  });

  it('writes nothing: the record keeps the name it kept, and the snapshot is untouched', async () => {
    const store = seeded();
    await filesListed(store);
    expect(store.patchDoc).not.toHaveBeenCalled();
    expect(store.upsertDoc).not.toHaveBeenCalled();
    expect(store.createDoc).not.toHaveBeenCalled();
    expect(store.data.get('certifications').get('cert-example').evidenceFiles).toEqual(KEPT);
    expect(store.data.get('ambassador').get(CERT_ROW).snapshot.title).toBe('Example Certification');
  });

  it('adds nothing else of the document to the answer: no folder, tag or text', async () => {
    const store = seeded();
    const res = await handlers(store).listEvidence(request(), context);
    expect(res.body).not.toMatch(/PRIVATE-FOLDER-NAME|private-tag|private text/);
  });

  it.each([
    ['in Trash', [letter({ deletedAt: '2026-09-01T00:00:00.000Z' })]],
    ['deleted', []],
    ['a file record, which a text reference does not name', [letter({ fileRecord: true })]],
    ['without a title', [letter({ title: '  ' })]],
    ['another kind of record under the same id', [letter({ docType: 'version' })]],
  ])('shows the kept name, and still answers the row, when the document is %s', async (_why, vault) => {
    expect(await filesListed(seeded(vault))).toEqual(KEPT);
  });

  it('shows the kept name when the read fails, and logs nothing of what was asked for', async () => {
    const logger = log();
    const store = seeded([letter()], { vaultFails: true });
    expect(await filesListed(store, { logger })).toEqual(KEPT);
    expect(logger.warn).toHaveBeenCalledTimes(1);
    const line = logger.warn.mock.calls[0].join(' ');
    expect(line).toContain('document names could not be read');
    expect(line).not.toMatch(/letter-1|Cover letter|cert-example/);
  });

  it('makes no read when no row names a text document', async () => {
    const store = seeded();
    store.data.get('certifications').get('cert-example').evidenceFiles = [KEPT[1]];
    expect(await filesListed(store)).toEqual([KEPT[1]]);
    expect(vaultReads(store)).toHaveLength(0);
  });

  it('answers one saved row the same way', async () => {
    const store = seeded();
    store.patchDoc = vi.fn(async (name, id, updates) => ({ ...store.data.get(name).get(id), ...updates }));
    const res = await handlers(store).patchEvidence(
      { ...request(), params: { id: CERT_ROW }, json: async () => ({ notes: 'a note' }) },
      context
    );
    expect(parse(res).item.source.files[0]).toEqual({ name: 'Cover letter (final)', vault: TEXT_REF });
    // The one write is the row's own save, and it carries no name.
    expect(store.patchDoc).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(store.patchDoc.mock.calls[0])).not.toContain('Cover letter');
  });
});

describe('who is shown the current name', () => {
  it('an editor, who may not open the document store, is shown the kept name and causes no read', async () => {
    const store = seeded();
    expect(await filesListed(store, { role: 'editor' })).toEqual(KEPT);
    expect(vaultReads(store)).toHaveLength(0);
  });

  it('a super_admin is shown it', async () => {
    expect((await filesListed(seeded(), { role: 'super_admin' }))[0].name).toBe('Cover letter (final)');
  });

  const withKey = (switches) => {
    const store = seeded();
    store.data.set(
      'admin_config',
      new Map([
        [
          'agent_content_key:koda',
          { id: 'agent_content_key:koda', capabilities: { ...defaultCapabilities(), ...switches } },
        ],
      ])
    );
    return store;
  };

  it('an agent key whose switch for the record’s Page is off gets no live read and no names', async () => {
    const store = withKey({ 'admin.spotlight': false });
    expect(await filesListed(store, { user: AGENT_USER, role: 'publisher' })).toBeUndefined();
    expect(vaultReads(store)).toHaveLength(0);
  });

  it('an agent key whose switch is on gets the kept name, whatever role its route row gives', async () => {
    const store = withKey({ 'admin.spotlight': true });
    expect(await filesListed(store, { user: AGENT_USER, role: 'publisher' })).toEqual(KEPT);
    expect(vaultReads(store)).toHaveLength(0);
  });

  it('nobody, an unknown role and a missing role are not shown it', () => {
    expect(mayReadCurrentNames(null)).toBe(false);
    expect(mayReadCurrentNames({ role: 'publisher' })).toBe(false);
    expect(mayReadCurrentNames({ user: person })).toBe(false);
    expect(mayReadCurrentNames({ user: person, role: 'viewer' })).toBe(false);
    expect(mayReadCurrentNames({ user: person, role: 'publisher' })).toBe(true);
  });
});

describe('withCurrentFileNames', () => {
  const auth = { user: person, role: 'publisher' };

  it('gives back the same rows, in order, changing only the rows it renamed', async () => {
    const store = memStore({ [VAULT]: [letter()] });
    const plain = { id: 'a' };
    const linked = { id: 'b', source: { found: true, files: [{ name: 'Old', vault: TEXT_REF }] } };
    const stored = { id: 'c', source: { found: true, files: [{ name: 'f.pdf', vault: FILE_REF }] } };
    const out = await withCurrentFileNames({ store }, [plain, linked, stored], auth);
    expect(out[0]).toBe(plain);
    expect(out[2]).toBe(stored);
    expect(out[1].source.files).toEqual([{ name: 'Cover letter (final)', vault: TEXT_REF }]);
    // The row given is not changed in place.
    expect(linked.source.files[0].name).toBe('Old');
  });

  it('asks once for a document that several rows name', async () => {
    const store = memStore({ [VAULT]: [letter()] });
    const row = (id) => ({ id, source: { files: [{ name: 'Old', vault: TEXT_REF }] } });
    const out = await withCurrentFileNames({ store }, [row('a'), row('b')], auth);
    expect(out.map((r) => r.source.files[0].name)).toEqual(['Cover letter (final)', 'Cover letter (final)']);
    expect(store.queryDocs).toHaveBeenCalledTimes(1);
    expect(store.queryDocs.mock.calls[0][2][1].value).toEqual(['letter-1']);
  });
});

describe('withCurrentFileNames, at its limits', () => {
  const auth = { user: person, role: 'publisher' };

  it('answers the kept name for a document past the most it asks for', async () => {
    const ids = Array.from({ length: MAX_NAMED_DOCUMENTS + 1 }, (_, i) => `d${i}`);
    const store = memStore({
      [VAULT]: ids.map((id) => letter({ id, title: `Now ${id}` })),
    });
    const rows = ids.map((id) => ({ id, source: { files: [{ name: 'Kept', vault: { documentId: id } }] } }));
    const out = await withCurrentFileNames({ store }, rows, auth);
    expect(out[0].source.files[0].name).toBe('Now d0');
    expect(out.at(-1).source.files[0].name).toBe('Kept');
    expect(out).toHaveLength(rows.length);
  });

  it('answers an editor the kept name on a saved row too', async () => {
    const store = seeded();
    store.patchDoc = vi.fn(async (name, id, updates) => ({ ...store.data.get(name).get(id), ...updates }));
    const res = await handlers(store, { role: 'editor' }).patchEvidence(
      { ...request(), params: { id: CERT_ROW }, json: async () => ({ notes: 'a note' }) },
      context
    );
    expect(parse(res).item.source.files).toEqual(KEPT);
  });
});

describe('currentTitles', () => {
  it('checks each record itself, whatever the store answers', async () => {
    const answers = (doc) => ({ queryDocs: vi.fn(async () => [doc]) });
    const titles = async (doc) => [...(await currentTitles(answers(doc), ['letter-1'])).keys()];
    expect(await titles(letter())).toEqual(['letter-1']);
    expect(await titles(letter({ docType: 'version' }))).toEqual([]);
    expect(await titles(letter({ deletedAt: '2026-09-01T00:00:00.000Z' }))).toEqual([]);
    expect(await titles(letter({ fileRecord: true }))).toEqual([]);
    expect(await titles(null)).toEqual([]);
  });

  it('makes no read for no ids', async () => {
    const store = memStore();
    expect(await currentTitles(store, [])).toEqual(new Map());
    expect(store.queryDocs).not.toHaveBeenCalled();
  });

  it('answers only the ids asked for, even if the store answers more', async () => {
    const store = memStore({ [VAULT]: [letter(), letter({ id: 'letter-2', title: 'Other' })] });
    expect([...(await currentTitles(store, ['letter-2']))]).toEqual([['letter-2', 'Other']]);
  });

  it('asks for at most MAX_NAMED_DOCUMENTS ids', async () => {
    const store = memStore();
    await currentTitles(store, Array.from({ length: MAX_NAMED_DOCUMENTS + 5 }, (_, i) => `d${i}`));
    expect(store.queryDocs.mock.calls[0][2][1].value).toHaveLength(MAX_NAMED_DOCUMENTS);
  });

  it('reads the title and what its rule needs, never the text, folder, tags or link', () => {
    const fields = TITLES_BY_ID_QUERY.match(/^SELECT (.*) FROM c/)[1].split(', ');
    expect(fields).toEqual(['c.id', 'c.docType', 'c.title', 'c.fileRecord', 'c.deletedAt']);
  });

  it('has a WHERE clause that takes the documents asked for and no other', () => {
    const where = TITLES_BY_ID_QUERY.split(' WHERE ')[1];
    const params = [
      { name: '@docType', value: 'document' },
      { name: '@ids', value: ['letter-1'] },
    ];
    expect(evaluatePredicate(where, letter(), params)).toBe(true);
    expect(evaluatePredicate(where, letter({ id: 'letter-2' }), params)).toBe(false);
    expect(evaluatePredicate(where, letter({ docType: 'version' }), params)).toBe(false);
  });
});
