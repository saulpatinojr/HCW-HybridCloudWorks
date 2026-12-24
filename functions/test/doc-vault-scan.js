/**
 * Shared pieces for the tests of the Doc Vault's scan route
 * (src/lib/doc-vault/scan.js): made-up files of each kind it reads, and a
 * vault with one text document in it, a model that answers what the test
 * says, and a daily counter that always has room unless the test says not.
 *
 * Every text here is made up. Nothing is a real letter or a real program.
 */
import { deflateSync } from 'node:zlib';
import { vi } from 'vitest';
import { vaultBlobs, vaultStore } from './doc-vault-store.js';
import { makeZip } from './zip-fixture.js';
import { createDocVaultHandlers } from '../src/lib/doc-vault/handlers.js';

export const SCAN_NOW = new Date('2026-12-24T12:00:00.000Z');

/** A one-page PDF whose text layer holds `lines`; with no lines it has no text at all, like a scanned page. */
export function tinyPdf(lines) {
  const text = lines.map((line) => `(${line}) Tj 0 -16 Td`).join(' ');
  const stream = lines.length ? `BT /F1 12 Tf 72 720 Td ${text} ET` : '';
  return pdfOf(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
}

/**
 * A one-page PDF whose page is packed (deflate), holding `lines` made-up
 * lines: small on disk, very large once a reader unpacks it.
 */
export function packedPdf(lines) {
  const packed = deflateSync(Buffer.from(`BT /F1 12 Tf 72 720 Td ${'(Example words) Tj 0 -16 Td '.repeat(lines)}ET`));
  return pdfOf(`<< /Length ${packed.length} /Filter /FlateDecode >>\nstream\n${packed.toString('latin1')}\nendstream`);
}

/** A PDF of one page whose content is the given stream object. */
function pdfOf(contents) {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    contents,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let out = '%PDF-1.4\n';
  const offsets = [];
  objects.forEach((object, index) => {
    offsets.push(out.length);
    out += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = out.length;
  const rows = offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('');
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${rows}`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

/** The main part of a Word file, one paragraph for each given piece of XML. */
export const wordXml = (...paragraphs) =>
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${paragraphs
    .map((inner) => `<w:p><w:pPr><w:jc w:val="left"/></w:pPr>${inner}</w:p>`)
    .join('')}</w:body></w:document>`;

/** A run of typed text. */
export const run = (text) => `<w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">${text}</w:t></w:r>`;

/** A Word file whose main part is `xml`, packed with deflate as Word packs it. */
export const docxOf = (xml, part = {}) =>
  makeZip(['[Content_Types].xml', '_rels/.rels', { name: 'word/document.xml', data: xml, deflate: true, ...part }]);

/** The first bytes of a .png and of a .jpg, with padding: enough for the vault to tell the kind. */
export const PNG = Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), Buffer.alloc(32, 7)]);
export const JPG = Buffer.concat([Buffer.from('\xff\xd8\xff\xe0', 'latin1'), Buffer.alloc(32, 7)]);
export const GIF = Buffer.concat([Buffer.from('GIF89a', 'latin1'), Buffer.alloc(32, 7)]);

export const b64 = (bytes) => Buffer.from(bytes).toString('base64');

export const scanRequest = ({ id, body } = {}) => ({
  params: id === undefined ? {} : { id },
  query: { get: () => null },
  headers: { get: () => null },
  json: async () => body,
});

/**
 * A vault with one text document ("Example talk notes"), the handlers, and
 * the fakes around them.
 *
 * @param {object} [options]
 * @param {unknown} [options.answer] what the model answers; a function is called with the request
 * @param {object} [options.fields] fields of the text document, over the defaults
 * @param {boolean} [options.realCap] count scans with the real daily counter (daily-cap.js)
 * @param {object | null} [options.ai] the model router; null for a server with none
 */
export async function scanSetup({ answer = {}, fields = {}, realCap = false, ai } = {}) {
  let ids = 0;
  const store = vaultStore();
  const blobs = vaultBlobs();
  const context = { log: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() };
  const generateJsonResponse = vi.fn(async (request) =>
    typeof answer === 'function' ? answer(request) : answer
  );
  const takeDailyCap = vi.fn(async () => true);
  const handlers = createDocVaultHandlers({
    guard: { requireRole: vi.fn(async () => ({ user: { oid: 'admin-1' }, role: 'publisher', error: null })) },
    store,
    blobs,
    ai: ai === undefined ? { generateJsonResponse } : ai,
    ...(realCap ? {} : { takeDailyCap }),
    now: () => SCAN_NOW,
    uuid: () => `id-${++ids}`,
    newSalt: () => 's'.repeat(64),
  });
  const call = async (name, request) => {
    const res = await handlers[name](request, context);
    return { status: res.status, body: JSON.parse(res.body) };
  };
  const created = await call(
    'create',
    scanRequest({
      body: {
        fields: {
          title: 'Example talk notes',
          category: 'Notes',
          tags: [],
          body: 'A talk called Example Session was given on 14 March 2026.',
          relatedLink: null,
          ...fields,
        },
      },
    })
  );
  const doc = created.body.document;
  const attach = (filename, bytes) =>
    call('uploadAttachment', scanRequest({ id: doc.id, body: { filename, dataBase64: b64(bytes) } }));
  /** Store a file as a document of its own (a file record), and answer its document. */
  const storeFile = async (filename, bytes) =>
    (await call('createFile', scanRequest({ body: { filename, dataBase64: b64(bytes) } }))).body;
  const scan = (body, id = doc.id) => call('scan', scanRequest({ id, body }));
  /** Everything written to a log, as one string. */
  const logged = () =>
    JSON.stringify([context.log, context.warn, context.error, context.debug].map((fn) => fn.mock.calls));
  const scanRows = () => store.audit.filter((row) => row.action === 'doc_vault_scanned');
  return { store, blobs, context, call, doc, attach, storeFile, scan, generateJsonResponse, takeDailyCap, logged, scanRows };
}
