/**
 * The Doc Vault as a file store (files.js) and the kinds of file it keeps
 * (file-kinds.js), against the in-memory vault store and blob store.
 */
import { describe, it, expect, vi } from 'vitest';
import { failure, vaultBlobs, vaultStore } from '../../../test/doc-vault-store.js';
import { LIBRARY_DOCUMENTS_QUERY, createDocVaultHandlers } from './handlers.js';
import { sniffKind } from './file-kinds.js';

const NOW = new Date('2026-12-23T12:00:00.000Z');
const latin = (text) => Buffer.from(text, 'latin1');
const pdf = (text = 'one') => latin(`%PDF-1.7\n${text}\n%%EOF\n`);

function setup() {
  let ids = 0;
  const store = vaultStore();
  const blobs = vaultBlobs();
  const context = { log: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const handlers = createDocVaultHandlers({
    guard: { requireRole: async () => ({ user: { oid: 'admin-1' }, role: 'publisher', error: null }) },
    store,
    blobs,
    now: () => NOW,
    uuid: () => `id-${++ids}`,
    newSalt: () => 's'.repeat(64),
  });
  const call = async (name, { params = {}, body } = {}) => {
    const res = await handlers[name](
      { params, query: { get: () => null }, headers: { get: () => null }, json: async () => body },
      context
    );
    return { status: res.status, body: JSON.parse(res.body) };
  };
  const send = (filename, bytes, extra = {}) =>
    call('createFile', { body: { filename, dataBase64: bytes.toString('base64'), ...extra } });
  return { store, blobs, context, call, send };
}

describe('the kinds of file', () => {
  const pad = Buffer.alloc(16);
  const head = (text) => Buffer.concat([latin(text), pad]);

  it('tells a picture by its bytes', () => {
    expect(sniffKind(head('\x89PNG\r\n\x1a\n'))).toBe('png');
    expect(sniffKind(head('\xff\xd8\xff\xe0'))).toBe('jpg');
    expect(sniffKind(head('GIF89a'))).toBe('gif');
    expect(sniffKind(head('RIFF\0\0\0\0WEBP'))).toBe('webp');
    expect(sniffKind(head('RIFF\0\0\0\0WAVE'))).toBeNull();
    expect(sniffKind(head('\0\0\0\x18ftypheic'))).toBe('heic');
    // A film from the same phone has the same shape and another brand.
    expect(sniffKind(head('\0\0\0\x18ftypqt  '))).toBeNull();
  });

  it('takes text only when the name says text and the bytes are nothing else', () => {
    const text = Buffer.from('naïve, text\n', 'utf8');
    expect(sniffKind(text)).toBeNull();
    expect(sniffKind(text, 'pdf')).toBeNull();
    expect(sniffKind(text, 'csv')).toBe('csv');
    expect(sniffKind(Buffer.from([0x68, 0x00, 0x69]), 'txt')).toBeNull();
    expect(sniffKind(Buffer.from([0xc3, 0x28]), 'txt')).toBeNull();
    expect(sniffKind(pdf(), 'txt')).toBe('pdf');
    expect(sniffKind(Buffer.alloc(0), 'txt')).toBeNull();
  });
});

describe('storing a file as a document of its own', () => {
  it('makes a document with no text and the file on it, and lists it', async () => {
    const { store, blobs, call, send } = setup();
    const made = await send('Example_agreement.pdf', pdf(), { category: 'Agreement', tags: ['example'] });
    expect(made.status).toBe(201);
    expect(made.body).toMatchObject({
      outcome: 'created',
      file: {
        name: 'Example_agreement.pdf',
        kind: 'pdf',
        title: 'Example agreement',
        category: 'Agreement',
        tags: ['example'],
        fileRecord: true,
      },
      document: { version: 1, fileRecord: true, source: 'uploaded' },
    });
    expect(blobs.blobs.size).toBe(1);
    expect(store.documents()[0].body).toBe('');

    const { files, truncated } = (await call('listFiles')).body;
    expect(truncated).toBe(false);
    expect(files).toEqual([made.body.file]);
    expect(JSON.stringify(files)).not.toMatch(/blobPath|sha256/);
  });

  it('stores the bytes again when a removal cut short left only the name', async () => {
    const { blobs, send } = setup();
    const first = await send('a.pdf', pdf());
    blobs.blobs.clear();
    const again = await send('a.pdf', pdf());
    expect(again.status).toBe(201);
    expect(again.body.file.documentId).not.toBe(first.body.file.documentId);
    expect(blobs.blobs.size).toBe(1);
  });

  it('says how to save a text file that is not UTF-8', async () => {
    const { send } = setup();
    const refused = await send('list.csv', Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x0a]));
    expect(refused.status).toBe(415);
    expect(refused.body.error).toMatch(/CSV UTF-8/);
  });

  it('answers the stored file when the same bytes come again, whatever they are called', async () => {
    const { store, blobs, send } = setup();
    const first = await send('a.pdf', pdf());
    const again = await send('b.pdf', pdf(), { title: 'Another title' });
    expect(again.status).toBe(200);
    expect(again.body).toEqual({ ok: true, outcome: 'already_stored', file: first.body.file });
    expect(store.documents()).toHaveLength(1);
    expect(blobs.blobs.size).toBe(1);
  });

  it('numbers a different file with a title that is taken, and never makes it a version', async () => {
    const { store, send } = setup();
    await send('scan.pdf', pdf('one'));
    const second = await send('scan.pdf', pdf('two'));
    expect(second.body.file.title).toBe('scan (2)');
    expect(store.documents()).toHaveLength(2);
    expect(store.versions()).toHaveLength(0);
  });

  it('gives a file whose name has no letter or digit a title', async () => {
    const { send } = setup();
    expect((await send('--.pdf', pdf())).body.file.title).toBe('File');
  });

  it('leaves nothing behind when the bytes cannot be stored', async () => {
    const { store, blobs, send } = setup();
    blobs.uploadBlob.mockRejectedValueOnce(failure(500));
    expect((await send('a.pdf', pdf())).status).toBe(500);
    expect(store.documents()).toHaveLength(0);
    expect(store.attachments()).toHaveLength(0);
  });

  it('refuses a name and bytes that disagree, and an unknown category, before it writes', async () => {
    const { store, send } = setup();
    expect((await send('a.png', pdf())).status).toBe(415);
    expect((await send('a.svg', latin('<svg/>'))).status).toBe(400);
    expect((await send('a.pdf', pdf(), { category: 'Nope' })).status).toBe(400);
    expect(store.documents()).toHaveLength(0);
  });

  it('writes no name, title or tag to the audit rows or the log', async () => {
    const { store, context, send } = setup();
    await send('SENTINEL-name.pdf', pdf(), { title: 'SENTINEL title', tags: ['sentinel-tag'] });
    expect(store.audit.map((row) => row.action)).toEqual([
      'doc_vault_created',
      'doc_vault_attachment_added',
    ]);
    const written = JSON.stringify([store.audit, context.log.mock.calls, context.error.mock.calls]);
    expect(written).not.toMatch(/sentinel/i);
  });

  it('lets the title and tags be edited while the text stays empty; an ordinary document still needs text', async () => {
    const { call, send } = setup();
    const { document } = (await send('a.pdf', pdf())).body;
    const fields = { title: 'Renamed', category: 'Certificate', tags: ['x'], body: '', relatedLink: null };
    const edited = await call('update', { params: { id: document.id }, body: { fields, etag: document.etag } });
    expect(edited.status).toBe(200);
    expect(edited.body.document).toMatchObject({ title: 'Renamed', version: 2, fileRecord: true });
    const back = await call('restoreVersion', {
      params: { id: document.id },
      body: { version: 1, etag: edited.body.document.etag },
    });
    expect(back.body.document).toMatchObject({ title: 'a', version: 3, fileRecord: true });

    expect((await call('create', { body: { fields: { ...fields, title: 'Note' } } })).status).toBe(400);
  });

  it('also lists the text documents, as summaries and never with their text', async () => {
    const { call, send, store } = setup();
    const note = { title: 'Example notes', category: 'Notes', tags: ['example'], body: 'A made-up private paragraph.', relatedLink: null };
    const first = (await call('create', { body: { fields: note } })).body.document;
    const letter = (await call('create', { body: { fields: { ...note, title: 'Example letter', category: 'Letter' } } })).body.document;
    await send('a.pdf', pdf());

    const { body } = await call('listFiles');
    // What was there before is unchanged.
    expect(body).toMatchObject({ ok: true, truncated: false, maxBytes: 20 * 1024 * 1024 });
    expect(body.files).toHaveLength(1);
    // The two text documents, and not the file record: its file is already in `files`.
    expect(body.documents.map((doc) => doc.title).sort()).toEqual(['Example letter', 'Example notes']);
    expect(body.documents.every((doc) => doc.fileRecord === false)).toBe(true);
    const listed = (await call('list')).body.documents.filter((doc) => !doc.fileRecord);
    expect(body.documents).toEqual(expect.arrayContaining(listed));
    expect(body.documents.find((doc) => doc.id === first.id)).toEqual(listed.find((doc) => doc.id === first.id));
    expect(Object.keys(body.documents[0])).not.toContain('body');
    expect(JSON.stringify(body)).not.toContain('made-up private paragraph');

    // A text document in Trash is left out.
    await call('remove', { params: { id: letter.id }, body: { etag: letter.etag } });
    expect((await call('listFiles')).body.documents.map((doc) => doc.title)).toEqual(['Example notes']);
    // The list wrote no audit row beyond the ones the saves made: it returns no contents.
    expect(store.audit.some((row) => row.action === 'doc_vault_read')).toBe(false);
  });

  it('answers an empty list of documents for an empty vault, and asks the store for no text', async () => {
    const { call } = setup();
    expect((await call('listFiles')).body).toMatchObject({ files: [], documents: [] });
    expect(LIBRARY_DOCUMENTS_QUERY).not.toMatch(/c\.body\b|\*/);
    expect(LIBRARY_DOCUMENTS_QUERY).toMatch(/c\.bodyBytes/);
  });

  it('leaves the files of a document in Trash out of the list, and takes the same file anew', async () => {
    const { call, send } = setup();
    const { document } = (await send('a.pdf', pdf())).body;
    await call('remove', { params: { id: document.id }, body: { etag: document.etag } });
    expect((await call('listFiles')).body.files).toEqual([]);
    expect((await send('a.pdf', pdf())).body).toMatchObject({ outcome: 'created', file: { title: 'a (2)' } });
  });
});
