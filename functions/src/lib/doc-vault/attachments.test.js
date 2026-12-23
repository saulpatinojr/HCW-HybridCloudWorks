/**
 * The files kept with a Doc Vault document (attachments.js, owner decision
 * 2026-12-05), against the in-memory vault store and an in-memory blob store
 * (test/doc-vault-store.js).
 *
 * Pinned: only the kinds in file-kinds.js are kept, told by their bytes; the size and
 * count caps; the bytes go to the private `content` container under
 * `doc-vault/` and nowhere else; a download is a private attachment and is
 * recorded; a removal takes the blob first; deleting a document for good takes
 * its files; a document in Trash takes no file; the file's name never reaches
 * an audit row or a log line; and the editor's routes cannot name the folder.
 */
import { describe, it, expect, vi } from 'vitest';
import { vaultBlobs, vaultStore } from '../../../test/doc-vault-store.js';
import { makeZip } from '../../../test/zip-fixture.js';
import { createDocVaultHandlers } from './handlers.js';
import {
  ATTACHMENT_CONTAINER,
  MAX_ATTACHMENTS,
  MAX_ATTACHMENT_BASE64_CHARS,
  MAX_ATTACHMENT_BYTES,
  attachmentDocId,
  contentDisposition,
  isVaultBlobPath,
  readAttachmentName,
} from './attachment-file.js';
import { sniffKind } from './file-kinds.js';
import { PUBLIC_MEDIA_CONTAINERS, isReservedBlobPath } from '../blob-paths.js';
import { parseStorageRef } from '../gallery/storage-ref.js';
import { createAdminUploadHandlers } from '../admin-uploads.js';

const USER = { oid: 'admin-oid-1', sub: 'sub-1' };
const NOW = new Date('2026-12-05T12:00:00.000Z');
const SALT = 's'.repeat(64);
const NAME = 'PRIVATE-NAME-SENTINEL-7d2e cover letter.pdf';

const PDF = Buffer.from(
  '%PDF-1.7\n1 0 obj << /Type /Catalog >> endobj\ntrailer\n%%EOF\n',
  'latin1'
);
/** A Word document as its ZIP index lists it: the content types and the main document. */
const DOCX = makeZip(['[Content_Types].xml', '_rels/.rels', 'word/document.xml']);
/** A spreadsheet and a slide deck: the same ZIP, with their own main part. */
const XLSX = makeZip(['[Content_Types].xml', 'xl/workbook.xml']);
const PPTX = makeZip(['[Content_Types].xml', 'ppt/presentation.xml']);
/** A macro-enabled Word file (.docm) renamed .docx: it carries word/vbaProject.bin. */
const DOCM = makeZip(['[Content_Types].xml', 'word/document.xml', 'word/vbaProject.bin']);
/** Not a ZIP at all, though it starts like one and holds the part names as text. */
const FAKE_DOCX = Buffer.concat([
  Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x00, 0x00]),
  Buffer.from('[Content_Types].xml....word/document.xml....', 'latin1'),
]);
const EXE = Buffer.from('MZ\x90\x00 this program cannot be run in DOS mode', 'latin1');

const b64 = (bytes) => bytes.toString('base64');
const makeContext = () => ({ log: vi.fn(), warn: vi.fn(), error: vi.fn() });
const request = ({ id, attachmentId, body } = {}) => ({
  params: {
    ...(id === undefined ? {} : { id }),
    ...(attachmentId === undefined ? {} : { attachmentId }),
  },
  query: { get: () => null },
  headers: { get: () => null },
  json: async () => body,
});
const parse = (res) => ({
  status: res.status,
  headers: res.headers,
  body: JSON.parse(res.body),
});

async function setup() {
  let ids = 0;
  const store = vaultStore();
  const blobs = vaultBlobs();
  const context = makeContext();
  const handlers = createDocVaultHandlers({
    guard: {
      requireRole: vi.fn(async () => ({
        user: USER,
        role: 'publisher',
        error: null,
      })),
    },
    store,
    blobs,
    now: () => NOW,
    uuid: () => `att-${++ids}`,
    newSalt: () => SALT,
  });
  const raw = (name, req) => handlers[name](req, context);
  const call = async (name, req) => parse(await raw(name, req));
  const created = await call(
    'create',
    request({
      body: {
        fields: {
          title: 'Letter',
          category: 'Letter',
          tags: [],
          body: 'Dear team',
          relatedLink: null,
        },
      },
    })
  );
  const doc = created.body.document;
  // The create used ids for its audit row; the first file's id is att-1, in slot 0 (`0_att-1`).
  ids = 0;
  const attach = (filename, bytes, id = doc.id) =>
    call('uploadAttachment', request({ id, body: { filename, dataBase64: b64(bytes) } }));
  return { store, blobs, context, handlers, raw, call, doc, attach };
}

describe('the file rules', () => {
  it('tells a PDF and an Office file by their bytes', () => {
    expect(sniffKind(PDF)).toBe('pdf');
    expect(sniffKind(DOCX)).toBe('docx');
    expect(sniffKind(XLSX)).toBe('xlsx');
    expect(sniffKind(PPTX)).toBe('pptx');
    expect(sniffKind(makeZip(['[Content_Types].xml', 'a.txt']))).toBeNull();
    // Two formats' main parts in one archive is neither.
    expect(
      sniffKind(makeZip(['[Content_Types].xml', 'word/document.xml', 'xl/workbook.xml']))
    ).toBeNull();
    expect(sniffKind(DOCM)).toBeNull();
    expect(sniffKind(FAKE_DOCX)).toBeNull();
    // A real archive cut short loses its index, so it is not read as Word either.
    expect(sniffKind(DOCX.subarray(0, DOCX.length - 10))).toBeNull();
    expect(sniffKind(EXE)).toBeNull();
    expect(sniffKind(Buffer.from('%PDF'))).toBeNull();
    expect(sniffKind('%PDF-1.7 not a buffer')).toBeNull();
  });

  it('reads the kind from the name, drops a folder, and refuses what cannot be a file name', () => {
    expect(readAttachmentName('Letter.PDF')).toEqual({
      name: 'Letter.PDF',
      kind: 'pdf',
    });
    expect(readAttachmentName('C:\\Users\\me\\Résumé.docx')).toEqual({
      name: 'Résumé.docx',
      kind: 'docx',
    });
    expect(readAttachmentName('../../x.pdf')).toEqual({
      name: 'x.pdf',
      kind: 'pdf',
    });
    for (const bad of [
      '',
      '   ',
      'drawing.svg',
      'page.html',
      'letter.docm',
      'archive.zip',
      'pdf',
      '.pdf',
      'a\u0000.pdf',
      'a"b.pdf',
      'a\u0085b.pdf', // a C1 control
      'invoice\u202efdp.docx', // a right-to-left override: reads as "invoicexcod.pdf"
      'a\u200bb.pdf', // a zero-width space
      'a\ud800b.pdf', // a lone surrogate: half of a pair, which no header can carry
      `${'a'.repeat(200)}.pdf`,
      7,
      null,
    ]) {
      expect(readAttachmentName(bad).error, String(bad)).toEqual(expect.any(String));
    }
    // The sentence names the rule, never the name.
    expect(readAttachmentName('secret-plan.exe').error).not.toContain('secret-plan');
  });

  it('builds a download header no name can break out of', () => {
    const header = contentDisposition('Lettre "finale"; à envoyer.pdf');
    expect(header).toBe(
      `attachment; filename="Lettre _finale__ _ envoyer.pdf"; filename*=UTF-8''Lettre%20%22finale%22%3B%20%C3%A0%20envoyer.pdf`
    );
    expect(contentDisposition('a\r\nSet-Cookie: x.pdf')).not.toMatch(/[\r\n]/);
    // A name stored with a lone surrogate (before such names were refused) still downloads.
    expect(contentDisposition('a\ud800b.pdf')).toContain(`filename*=UTF-8''a%EF%BF%BDb.pdf`);
  });

  it('keeps the bytes in a container the public media route does not serve, in a folder the editor routes refuse', () => {
    expect(PUBLIC_MEDIA_CONTAINERS.has(ATTACHMENT_CONTAINER)).toBe(false);
    expect(isReservedBlobPath('doc-vault/abc/att.pdf')).toBe(true);
    expect(isReservedBlobPath('/Doc-Vault/abc/att.pdf')).toBe(true);
    expect(isReservedBlobPath('ambassador/abc/att.pdf')).toBe(false);
    expect(parseStorageRef('content/doc-vault/abc/att.pdf')).toBeNull();
    expect(parseStorageRef('/api/public/media/content/doc-vault/abc/att.pdf')).toBeNull();
    // Other spellings storage resolves to the same folder (#review 2026-12-05).
    for (const spelled of [
      './doc-vault/abc/att.pdf',
      'x/../doc-vault/abc/att.pdf',
      'doc-vault\\abc\\att.pdf',
      '//doc-vault//abc/att.pdf',
      'covers/../../doc-vault/abc/att.pdf',
      'doc-vault',
    ]) {
      expect(isReservedBlobPath(spelled), spelled).toBe(true);
    }
    expect(isReservedBlobPath('doc-vaults/abc.pdf')).toBe(false);
    expect(isReservedBlobPath('x/doc-vault/abc.pdf')).toBe(false);
    for (const ref of [
      'content/./doc-vault/abc/att.pdf',
      'content/x/../doc-vault/abc/att.pdf',
      'content/doc-vault\\abc\\att.pdf',
      '/api/public/media/content/x/%2E%2E/doc-vault/abc/att.pdf',
      'https://stexample.blob.core.windows.net/content/x/%2E%2E/doc-vault/a.pdf',
    ]) {
      expect(parseStorageRef(ref), ref).toBeNull();
    }
    expect(parseStorageRef('content/ambassador/abc/att.pdf')).toEqual({
      container: 'content',
      blobName: 'ambassador/abc/att.pdf',
    });
  });

  it('the editor upload route refuses the folder in any container', async () => {
    const storage = { uploadBlob: vi.fn() };
    const { uploadFile } = createAdminUploadHandlers({
      guard: {
        requireRole: vi.fn(async () => ({
          user: { uid: 'u1' },
          role: 'editor',
        })),
      },
      storage,
    });
    for (const path of ['doc-vault/abc/att.pdf', 'Doc-Vault/abc/x.pdf']) {
      const res = await uploadFile(
        {
          method: 'POST',
          params: { container: 'content' },
          headers: { get: () => null },
          json: async () => ({
            path,
            contentType: 'application/pdf',
            dataBase64: b64(PDF),
          }),
        },
        makeContext()
      );
      expect(res.status, path).toBe(400);
      expect(JSON.parse(res.body).error).toBe('That folder is reserved');
    }
    expect(storage.uploadBlob).not.toHaveBeenCalled();
  });
});

describe('attaching a file', () => {
  it('stores a PDF in private storage, records it without its name, and lists it', async () => {
    const { attach, call, store, blobs, doc, context } = await setup();
    const res = await attach(NAME, PDF);
    expect(res.status).toBe(201);
    expect(res.body.attachment).toEqual({
      id: '0_att-1',
      name: NAME,
      kind: 'pdf',
      contentType: 'application/pdf',
      bytes: PDF.length,
      addedAt: NOW.toISOString(),
    });
    const path = `doc-vault/${doc.id}/att-1.pdf`;
    expect(blobs.uploadBlob).toHaveBeenCalledWith(
      'content',
      path,
      expect.any(Buffer),
      'application/pdf',
      {
        overwrite: false,
      }
    );
    expect(blobs.blobs.get(path).body.equals(PDF)).toBe(true);
    expect(store.get(attachmentDocId(doc.id, '0_att-1'))).toMatchObject({
      docType: 'attachment',
      documentId: doc.id,
      blobPath: path,
      addedBy: 'admin-oid-1',
    });
    const row = store.audit.find((r) => r.action === 'doc_vault_attachment_added');
    expect(row.details).toMatchObject({
      documentId: doc.id,
      attachmentId: '0_att-1',
      kind: 'pdf',
      bytes: PDF.length,
    });
    expect(JSON.stringify(store.audit)).not.toContain('SENTINEL');
    expect(
      JSON.stringify([context.log.mock.calls, context.warn.mock.calls, context.error.mock.calls])
    ).not.toContain('SENTINEL');

    const listed = await call('listAttachments', request({ id: doc.id }));
    expect(listed.status).toBe(200);
    expect(listed.body).toMatchObject({
      ok: true,
      limit: MAX_ATTACHMENTS,
      maxBytes: MAX_ATTACHMENT_BYTES,
    });
    expect(listed.body.attachments).toEqual([res.body.attachment]);
    expect(JSON.stringify(listed.body)).not.toContain('doc-vault/');
    expect(listed.headers['Cache-Control']).toBe('private, no-store');
  });

  it('does not change the document, so a tab that has it open can still save', async () => {
    const { attach, store, doc } = await setup();
    const before = store.get(doc.id)._etag;
    await attach('letter.docx', DOCX);
    expect(store.get(doc.id)._etag).toBe(before);
  });

  it('stores a Word document with the Word type, whatever the browser declared', async () => {
    const { call, doc, blobs } = await setup();
    const res = await call(
      'uploadAttachment',
      request({
        id: doc.id,
        body: {
          filename: 'letter.docx',
          dataBase64: b64(DOCX),
          contentType: 'text/html',
        },
      })
    );
    expect(res.status).toBe(201);
    expect(blobs.uploadBlob.mock.calls[0][3]).toBe(
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    );
  });

  it.each([
    ['a program named as a PDF', 'letter.pdf', EXE, 415, 'WRONG_TYPE'],
    ['a Word file named as a PDF', 'letter.pdf', DOCX, 415, 'WRONG_TYPE'],
    ['a PDF named as a Word file', 'letter.docx', PDF, 415, 'WRONG_TYPE'],
    ['a spreadsheet named as a Word file', 'letter.docx', XLSX, 415, 'WRONG_TYPE'],
    ['a web page', 'notes.html', Buffer.from('hello'), 400, 'BAD_FILENAME'],
    ['an empty file', 'letter.pdf', Buffer.alloc(0), 400, 'EMPTY_FILE'],
  ])('refuses %s and stores nothing', async (_label, filename, bytes, status, code) => {
    const { attach, store, blobs } = await setup();
    const res = await attach(filename, bytes);
    expect(res.status).toBe(status);
    expect(res.body.code).toBe(code);
    expect(blobs.uploadBlob).not.toHaveBeenCalled();
    expect(store.attachments()).toEqual([]);
  });

  it('refuses a file over 20 MB before it decodes it, and one just over once decoded', async () => {
    const { call, doc, blobs } = await setup();
    const tooLong = await call(
      'uploadAttachment',
      request({
        id: doc.id,
        body: {
          filename: 'big.pdf',
          dataBase64: 'A'.repeat(MAX_ATTACHMENT_BASE64_CHARS + 4),
        },
      })
    );
    expect(tooLong.status).toBe(413);
    const over = Buffer.concat([PDF, Buffer.alloc(MAX_ATTACHMENT_BYTES)]);
    const decoded = await call(
      'uploadAttachment',
      request({
        id: doc.id,
        body: {
          filename: 'big.pdf',
          dataBase64: b64(over).slice(0, MAX_ATTACHMENT_BASE64_CHARS),
        },
      })
    );
    expect(decoded.status).toBe(413);
    expect(blobs.uploadBlob).not.toHaveBeenCalled();
  });

  it(`holds at most ${MAX_ATTACHMENTS} files`, async () => {
    const { attach } = await setup();
    for (let i = 0; i < MAX_ATTACHMENTS; i += 1)
      expect((await attach(`f${i}.pdf`, PDF)).status).toBe(201);
    const res = await attach('one-more.pdf', PDF);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('TOO_MANY_ATTACHMENTS');
  });

  it('keeps the limit when two uploads race for the last place', async () => {
    const { attach, call, doc, blobs } = await setup();
    for (let i = 0; i < MAX_ATTACHMENTS - 1; i += 1)
      expect((await attach(`f${i}.pdf`, PDF)).status).toBe(201);
    const [first, second] = await Promise.all([attach('x.pdf', PDF), attach('y.pdf', PDF)]);
    expect([first.status, second.status].sort()).toEqual([201, 409]);
    expect([first, second].find((r) => r.status === 409).body.code).toBe('TOO_MANY_ATTACHMENTS');
    const listed = await call('listAttachments', request({ id: doc.id }));
    expect(listed.body.attachments).toHaveLength(MAX_ATTACHMENTS);
    // The refused upload took its own bytes out again.
    expect(blobs.deleteBlob).toHaveBeenCalledTimes(1);
  });

  it('keeps the limit when the list it read is stale, as on another server instance', async () => {
    const { attach, call, doc, blobs, store } = await setup();
    for (let i = 0; i < MAX_ATTACHMENTS; i += 1)
      expect((await attach(`f${i}.pdf`, PDF)).status).toBe(201);
    // This upload's list misses every file another instance wrote; each slot's create still refuses.
    store.queryDocs.mockImplementationOnce(async () => []);
    const res = await attach('late.pdf', PDF);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('TOO_MANY_ATTACHMENTS');
    expect(blobs.deleteBlob).toHaveBeenCalledTimes(1);
    const listed = await call('listAttachments', request({ id: doc.id }));
    expect(listed.body.attachments).toHaveLength(MAX_ATTACHMENTS);
  });

  it('takes the first free slot again after a file is removed', async () => {
    const { attach, call, doc } = await setup();
    const ids = [];
    for (let i = 0; i < 3; i += 1) ids.push((await attach(`f${i}.pdf`, PDF)).body.attachment.id);
    expect(ids.map((id) => id.split('_')[0])).toEqual(['0', '1', '2']);
    const removed = await call('deleteAttachment', request({ id: doc.id, attachmentId: ids[1] }));
    expect(removed.status).toBe(200);
    const res = await attach('again.pdf', PDF);
    expect(res.status).toBe(201);
    expect(res.body.attachment.id).toMatch(/^1_/);
  });

  it('does not keep a file on a document made again under the same id while the file was on its way', async () => {
    const { attach, call, doc, store, blobs } = await setup();
    // While the bytes are stored, the document is deleted for good and made again
    // with the same title: the same id, a later creation time.
    blobs.uploadBlob.mockImplementationOnce(async (container, path, bytes) => {
      blobs.blobs.set(path, { body: Buffer.from(bytes) });
      const stored = store.docs.get(doc.id);
      store.docs.set(doc.id, { ...stored, createdAt: '2026-12-05T12:30:00.000Z' });
    });
    const res = await attach('a.pdf', PDF);
    expect(res.status).toBe(404);
    expect(blobs.blobs.size).toBe(0);
    expect((await call('listAttachments', request({ id: doc.id }))).body.attachments).toEqual([]);
  });

  it('refuses a document that is not there, or in Trash', async () => {
    const { attach, call, doc } = await setup();
    expect((await attach('a.pdf', PDF, 'no-such-doc')).status).toBe(404);
    expect((await attach('a.pdf', PDF, 'bad id!')).body.code).toBe('BAD_ID');
    await call('remove', request({ id: doc.id, body: { etag: doc.etag } }));
    const res = await attach('a.pdf', PDF);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('IN_TRASH');
  });

  it('takes the file out again when the document is deleted for good while it uploads', async () => {
    const { attach, store, blobs, doc } = await setup();
    blobs.uploadBlob.mockImplementationOnce(async (container, path, bytes, type) => {
      blobs.blobs.set(path, { body: bytes, contentType: type });
      store.docs.delete(doc.id);
    });
    const res = await attach('a.pdf', PDF);
    expect(res.status).toBe(404);
    expect(blobs.blobs.size).toBe(0);
    expect(store.attachments()).toEqual([]);
  });

  it('keeps the file and fails as 500 when the document cannot be read back, rather than taking it for gone', async () => {
    const { attach, store, blobs } = await setup();
    blobs.uploadBlob.mockImplementationOnce(async (container, path, bytes, type) => {
      blobs.blobs.set(path, { body: bytes, contentType: type });
      store.fail('readDoc', Object.assign(new Error('down'), { code: 503 }));
    });
    const res = await attach('a.pdf', PDF);
    expect(res.status).toBe(500);
    expect(blobs.blobs.size).toBe(1);
    expect(store.attachments()).toHaveLength(1);
  });

  it('removes the stored bytes when the item cannot be written', async () => {
    const { attach, store, blobs } = await setup();
    store.fail('createDoc', Object.assign(new Error('down'), { code: 503 }));
    const res = await attach('a.pdf', PDF);
    expect(res.status).toBe(500);
    expect(blobs.blobs.size).toBe(0);
  });
});

describe('reading and removing a file', () => {
  it('downloads the bytes as a private attachment and records the read', async () => {
    const { attach, raw, store, doc } = await setup();
    await attach(NAME, PDF);
    const res = await raw('downloadAttachment', request({ id: doc.id, attachmentId: '0_att-1' }));
    expect(res.status).toBe(200);
    expect(Buffer.from(res.body).equals(PDF)).toBe(true);
    expect(res.headers).toEqual({
      'Content-Type': 'application/pdf',
      'Content-Disposition': contentDisposition(NAME),
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
    });
    const read = store.audit.filter((r) => r.action === 'doc_vault_read');
    expect(read).toHaveLength(1);
    expect(read[0].details).toMatchObject({
      documentId: doc.id,
      attachmentId: '0_att-1',
    });
    expect(JSON.stringify(store.audit)).not.toContain('SENTINEL');
  });

  it('answers 404 for a file of another document, a missing one, and one whose bytes are gone', async () => {
    const { attach, call, store, blobs, doc } = await setup();
    await attach('a.pdf', PDF);
    const other = await call(
      'create',
      request({
        body: {
          fields: {
            title: 'Other',
            category: 'Notes',
            tags: [],
            body: 'x',
            relatedLink: null,
          },
        },
      })
    );
    const foreign = await call(
      'downloadAttachment',
      request({ id: other.body.document.id, attachmentId: '0_att-1' })
    );
    expect(foreign.status).toBe(404);
    expect(
      (await call('downloadAttachment', request({ id: doc.id, attachmentId: '9_att-9' }))).status
    ).toBe(404);
    // The right slot with another file's id is not that file.
    expect(
      (await call('downloadAttachment', request({ id: doc.id, attachmentId: '0_att-7' }))).status
    ).toBe(404);
    expect(
      (await call('downloadAttachment', request({ id: doc.id, attachmentId: 'a/b' }))).body.code
    ).toBe('BAD_ATTACHMENT_ID');
    blobs.blobs.clear();
    const gone = await call('downloadAttachment', request({ id: doc.id, attachmentId: '0_att-1' }));
    expect(gone.status).toBe(404);
    expect(gone.body.code).toBe('ATTACHMENT_NOT_FOUND');
    expect(store.audit.filter((r) => r.action === 'doc_vault_read')).toHaveLength(0);
  });

  it.each([
    ['another folder', 'ambassador/someone-else.pdf'],
    ['a climb out of the folder', 'doc-vault/../ambassador/someone-else.pdf'],
    ['a backslash climb', 'doc-vault\\..\\ambassador\\x.pdf'],
    ['a doubled slash', 'doc-vault//x.pdf'],
    ['the folder itself', 'doc-vault/'],
  ])('reads and deletes no blob at %s, whatever the item says', async (_label, path) => {
    const { attach, call, store, blobs, doc } = await setup();
    await attach('a.pdf', PDF);
    const item = store.attachments()[0];
    item.blobPath = path;
    blobs.readBlobForDelivery.mockClear();
    blobs.deleteBlob.mockClear();
    const ids = request({ id: doc.id, attachmentId: '0_att-1' });
    for (const route of ['downloadAttachment', 'deleteAttachment']) {
      const res = await call(route, ids);
      expect(res.status, route).toBe(404);
      expect(res.body.code).toBe('ATTACHMENT_NOT_FOUND');
    }
    // Delete forever lists the items, and such an item is not one of them.
    const listed = await call('listAttachments', request({ id: doc.id }));
    expect(listed.body.attachments).toEqual([]);
    expect(blobs.readBlobForDelivery).not.toHaveBeenCalled();
    expect(blobs.deleteBlob).not.toHaveBeenCalled();
  });

  it('tells a vault blob path from one that only starts like one', () => {
    expect(isVaultBlobPath('doc-vault/abc/0f.pdf')).toBe(true);
    for (const bad of ['doc-vault/../x.pdf', 'doc-vault/./a.pdf', 'doc-vault/', 'x/doc-vault/a.pdf', null]) {
      expect(isVaultBlobPath(bad), String(bad)).toBe(false);
    }
  });

  it('removes the blob first, then the item, and records it', async () => {
    const { attach, call, store, blobs, doc } = await setup();
    await attach('a.pdf', PDF);
    const order = [];
    blobs.deleteBlob.mockImplementationOnce(async (container, path) => {
      order.push('blob');
      blobs.blobs.delete(path);
    });
    store.deleteDoc.mockImplementationOnce(async (container, id) => {
      order.push('item');
      store.docs.delete(id);
    });
    const res = await call('deleteAttachment', request({ id: doc.id, attachmentId: '0_att-1' }));
    expect(res.body).toEqual({ ok: true, removed: '0_att-1' });
    expect(order).toEqual(['blob', 'item']);
    expect(blobs.blobs.size).toBe(0);
    expect(store.attachments()).toEqual([]);
    expect(store.audit.some((r) => r.action === 'doc_vault_attachment_removed')).toBe(true);
  });

  it('keeps the files of a document in Trash readable, but not removable until it is put back', async () => {
    const { attach, call, raw, doc } = await setup();
    await attach('a.pdf', PDF);
    await call('remove', request({ id: doc.id, body: { etag: doc.etag } }));
    expect(
      (await raw('downloadAttachment', request({ id: doc.id, attachmentId: '0_att-1' }))).status
    ).toBe(200);
    expect((await call('listAttachments', request({ id: doc.id }))).body.attachments).toHaveLength(
      1
    );
    const res = await call('deleteAttachment', request({ id: doc.id, attachmentId: '0_att-1' }));
    expect(res.body.code).toBe('IN_TRASH');
  });

  it('deleting a document for good removes its files, blobs and items', async () => {
    const { attach, call, store, blobs, doc } = await setup();
    await attach('a.pdf', PDF);
    await attach('b.docx', DOCX);
    const trashed = await call('remove', request({ id: doc.id, body: { etag: doc.etag } }));
    const gone = await call(
      'remove',
      request({
        id: doc.id,
        body: { etag: trashed.body.document.etag, permanent: true },
      })
    );
    expect(gone.body).toMatchObject({ ok: true, permanent: true });
    expect(blobs.blobs.size).toBe(0);
    expect(store.attachments()).toEqual([]);
    expect(store.get(doc.id)).toBeNull();
  });
});
