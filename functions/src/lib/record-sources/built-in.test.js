/**
 * The two record sources that are kept as code, not in the database: the
 * built-in designs and the labs (readers.js, cms/built-in-records.js). What
 * must hold: they are listed without a database query; a lab that is not
 * open is never a row; every row has a page on the site; and the list of
 * sources the evidence import files from is the import's own.
 */
import { describe, it, expect, vi } from 'vitest';
import { IMPORT_READERS } from '../ambassador/import-readers.js';
import { BUILT_IN_DESIGNS, BUILT_IN_LABS } from '../cms/built-in-records.js';
import { listRecords, readRecordRows } from './list.js';
import { RECORD_READERS, buildRecordReaders, isOpenLab } from './readers.js';
import { IMPORT_SOURCE_IDS, recordSourceById } from './sources.js';

const store = () => ({ queryDocs: vi.fn(async () => []), readDoc: vi.fn(async () => null) });
const SITE = 'https://hybridcloudworks.com';

describe('the built-in designs', () => {
  it('are listed from the list the server keeps, with no database query', async () => {
    const fake = store();
    const rows = await readRecordRows(fake, 'designs');
    expect(rows.map((row) => row.id)).toEqual(BUILT_IN_DESIGNS.map((design) => design.id));
    expect(fake.queryDocs).not.toHaveBeenCalled();
  });

  it('answer a title, the page on the site and the provider as the technology', async () => {
    const [first] = await readRecordRows(store(), 'designs');
    const design = BUILT_IN_DESIGNS[0];
    expect(first).toEqual({
      id: design.id,
      title: design.title,
      date: null,
      url: `${SITE}${design.path}`,
      technology: design.provider,
    });
  });

  it('are searched by title and filtered by provider like any other source', async () => {
    const design = BUILT_IN_DESIGNS[0];
    const found = await listRecords(store(), 'designs', { q: design.title.toUpperCase() });
    expect(found.rows.map((row) => row.id)).toContain(design.id);
    const filtered = await listRecords(store(), 'designs', { technology: design.provider });
    expect(filtered.rows.every((row) => row.technology === design.provider)).toBe(true);
    expect(filtered.technologies).toContain(design.provider);
  });

  it('have ids that are each used once and name the provider and the slug', () => {
    const ids = BUILT_IN_DESIGNS.map((design) => design.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const design of BUILT_IN_DESIGNS) {
      expect(design.id.startsWith(`${design.provider}:`), design.id).toBe(true);
      expect(design.path.startsWith(`/${design.provider}/`), design.id).toBe(true);
    }
  });
});

describe('a built-in design that a published design stands on', () => {
  const design = BUILT_IN_DESIGNS[0];
  const published = {
    id: 'piece-design',
    title: 'Example published design',
    Live: true,
    contentStatus: 'published',
    slugPageUrl: `${SITE}${design.path}`,
  };
  const withLive = (rows) => ({ queryDocs: vi.fn(async () => rows), readDoc: vi.fn(async () => null) });

  it('is left out of the picker’s list, and every other design stays', async () => {
    const listed = await listRecords(withLive([published]), 'designs', { limit: 200 });
    expect(listed.rows.map((row) => row.id)).not.toContain(design.id);
    expect(listed.rows).toHaveLength(BUILT_IN_DESIGNS.length - 1);
  });

  it('stays when the piece at its address is not one a visitor can open', async () => {
    const draft = { ...published, Live: false, contentStatus: 'drafting' };
    const listed = await listRecords(withLive([draft]), 'designs', { limit: 200 });
    expect(listed.rows.map((row) => row.id)).toContain(design.id);
  });

  it('is still named for a relation that already points at it', async () => {
    const rows = await readRecordRows(withLive([published]), 'designs');
    expect(rows.map((row) => row.id)).toContain(design.id);
  });

  it('offers every design when the live pieces cannot be read', async () => {
    const failing = { queryDocs: vi.fn(async () => Promise.reject(new Error('example failure'))), readDoc: vi.fn() };
    const listed = await listRecords(failing, 'designs', { limit: 200 });
    expect(listed.ok).toBe(true);
    expect(listed.rows).toHaveLength(BUILT_IN_DESIGNS.length);
  });
});

describe('the labs', () => {
  const open = BUILT_IN_LABS.filter(isOpenLab);

  it('lists only the labs that are open, with no database query', async () => {
    const fake = store();
    const rows = await readRecordRows(fake, 'labs');
    expect(rows.map((row) => row.id)).toEqual(open.map((lab) => lab.id));
    expect(fake.queryDocs).not.toHaveBeenCalled();
  });

  it('never offers a lab that is not open, by the reader’s own rule', () => {
    expect(RECORD_READERS.labs.accepts({ status: 'coming' })).toBe(false);
    expect(RECORD_READERS.labs.accepts({ status: 'available' })).toBe(true);
    for (const value of [{}, null, undefined, { status: 'Available' }]) {
      expect(RECORD_READERS.labs.accepts(value), JSON.stringify(value)).toBe(false);
    }
  });

  it('answers the provider hubs a lab is listed under as its technologies', async () => {
    const lab = open[0];
    const row = (await readRecordRows(store(), 'labs')).find((entry) => entry.id === lab.id);
    expect(row).toEqual({
      id: lab.id,
      title: lab.title,
      date: null,
      url: `${SITE}${lab.path}`,
      technology: lab.providers[0],
      technologies: lab.providers,
    });
  });

  it('every lab in the list says whether it is open, in one of the two words', () => {
    for (const lab of BUILT_IN_LABS) expect(['available', 'coming'], lab.id).toContain(lab.status);
  });
});

describe('a reader of records kept as code', () => {
  it('names `docs` in place of a container and a query', () => {
    const made = buildRecordReaders(['workshops'], {
      workshops: { docs: () => [{ id: 'w-1', name: 'Example workshop' }], toRow: (doc) => ({ id: doc.id, title: doc.name }) },
    });
    expect(made.workshops.docs()).toHaveLength(1);
    expect(made.workshops.container).toBeUndefined();
    expect(Object.isFrozen(made.workshops)).toBe(true);
  });

  it('is left out when it names neither, or has no row function', () => {
    expect(buildRecordReaders(['workshops'], { workshops: { toRow: () => ({}) } })).toEqual({});
    expect(buildRecordReaders(['workshops'], { workshops: { docs: () => [] } })).toEqual({});
    expect(buildRecordReaders(['workshops'], { workshops: { docs: 'rows', toRow: () => ({}) } })).toEqual({});
  });
});

describe('the sources the evidence import files from', () => {
  it('are the import’s own readers, and each is a record source', () => {
    expect([...IMPORT_SOURCE_IDS].sort()).toEqual(Object.keys(IMPORT_READERS).sort());
    for (const id of IMPORT_SOURCE_IDS) expect(recordSourceById(id), id).not.toBeNull();
  });

  it('do not include a source that is only picked from', () => {
    for (const id of ['designs', 'labs', 'recordings']) expect(IMPORT_SOURCE_IDS).not.toContain(id);
  });
});
