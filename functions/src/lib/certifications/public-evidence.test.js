/**
 * What a visitor may see of a certification's evidence: only what the owner
 * ticked, checked against the records as they are when the file is asked
 * for. Every fixture is made up.
 */
import { describe, expect, it, vi } from 'vitest';
import {
  createPublicEvidenceHandlers,
  publicEvidenceOf,
  publicFileRefs,
  publicLinks,
} from './public-evidence.js';
import { attachmentDocId } from '../doc-vault/attachment-file.js';
import { cleanPrerequisites } from '../admin-crud/cert-prerequisites.js';
import { validateCertification } from '../admin-crud/certification-rules.js';
import { makesDocumentPublic } from '../admin-crud/cert-evidence-files.js';
import { createSnapshotPublishHandlers } from '../snapshots-publish.js';

const DOC = 'doc-example';
const FILE = '0_file-a';
const OTHER = '1_file-b';
const ref = (attachmentId, extra = {}) => ({
  name: 'Example file',
  vault: { documentId: DOC, attachmentId },
  ...extra,
});

const vaultDoc = (extra = {}) => ({ id: DOC, docType: 'document', deletedAt: null, ...extra });
const vaultFile = (attachmentId, extra = {}) => ({
  id: attachmentDocId(DOC, attachmentId),
  docType: 'attachment',
  documentId: DOC,
  attachmentId,
  name: 'Example certificate.pdf',
  kind: 'pdf',
  blobPath: `doc-vault/${DOC}/${attachmentId.slice(2)}.pdf`,
  ...extra,
});

const cert = (extra = {}) => ({
  id: 'cert-a',
  name: 'Example Certification A',
  display: true,
  evidence: [
    { label: 'Shown link', url: 'https://example.com/shown', public: true },
    { label: 'Private link', url: 'https://example.com/private' },
  ],
  evidenceFiles: [ref(FILE, { public: true }), ref(OTHER)],
  ...extra,
});

function storeOf({ certs = [cert()], vault = [vaultDoc(), vaultFile(FILE), vaultFile(OTHER)] } = {}) {
  const tables = { certifications: certs, doc_vault: vault };
  return {
    readDoc: vi.fn(async (name, id) => (tables[name] || []).find((d) => d.id === id) || null),
    queryDocs: vi.fn(async (name) => tables[name] || []),
    upsertDoc: vi.fn(async (name, doc) => doc),
  };
}

const blobs = () => ({ readBlobForDelivery: vi.fn(async () => ({ body: Buffer.from('%PDF-') })) });
const ask = (store, params, storage = blobs()) =>
  createPublicEvidenceHandlers({ store, blobs: storage }).getEvidenceFile(
    { params },
    { error: vi.fn() }
  );
const params = (extra = {}) => ({ certId: 'cert-a', documentId: DOC, attachmentId: FILE, ...extra });

describe('what is ticked', () => {
  it('names only the ticked links and the ticked files', () => {
    expect(publicLinks(cert())).toEqual([{ label: 'Shown link', url: 'https://example.com/shown' }]);
    expect(publicFileRefs(cert())).toEqual([{ documentId: DOC, attachmentId: FILE }]);
  });

  it('reads a tick only when it is exactly true', () => {
    const loose = cert({
      evidence: [{ label: 'x', url: 'https://example.com/x', public: 'yes' }],
      evidenceFiles: [ref(FILE, { public: 1 })],
    });
    expect(publicLinks(loose)).toEqual([]);
    expect(publicFileRefs(loose)).toEqual([]);
  });

  it('never names a text document, which has no file to show', () => {
    const text = cert({ evidenceFiles: [{ name: 'Notes', vault: { documentId: DOC }, public: true }] });
    expect(publicFileRefs(text)).toEqual([]);
  });

  it('keeps the tick through a save, and nothing else new', () => {
    const { value } = validateCertification(
      { evidence: cert().evidence, evidenceFiles: cert().evidenceFiles },
      { id: 'cert-a' }
    );
    expect(value.evidence).toEqual([
      { label: 'Shown link', url: 'https://example.com/shown', public: true },
      { label: 'Private link', url: 'https://example.com/private' },
    ]);
    expect(value.evidenceFiles.map((entry) => entry.public)).toEqual([true, undefined]);
  });
});

describe('the public list of one certification', () => {
  it('lists ticked links, then ticked files by the name the vault gives today', async () => {
    expect(await publicEvidenceOf(storeOf(), cert())).toEqual([
      { type: 'link', label: 'Shown link', url: 'https://example.com/shown' },
      {
        type: 'document',
        name: 'Example certificate.pdf',
        kind: 'pdf',
        documentId: DOC,
        attachmentId: FILE,
      },
    ]);
  });

  it.each([
    ['is gone', { vault: [vaultDoc()] }],
    ['is in the bin', { vault: [vaultDoc({ deletedAt: '2026-01-01T00:00:00Z' }), vaultFile(FILE)] }],
    ['cannot be shown by a browser', { vault: [vaultDoc(), vaultFile(FILE, { kind: 'docx' })] }],
    ['is kept outside the vault folder', { vault: [vaultDoc(), vaultFile(FILE, { blobPath: 'other/x.pdf' })] }],
  ])('leaves out a file that %s', async (_why, tables) => {
    const listed = await publicEvidenceOf(storeOf(tables), cert());
    expect(listed.map((entry) => entry.type)).toEqual(['link']);
  });

  it('keeps the links when the vault cannot be read, and writes it down', async () => {
    const store = storeOf();
    store.readDoc.mockRejectedValue(new Error('unreachable'));
    const log = { warn: vi.fn() };
    const listed = await publicEvidenceOf(store, cert(), log);
    expect(listed.map((entry) => entry.type)).toEqual(['link']);
    expect(log.warn).toHaveBeenCalledTimes(1);
  });
});

describe('GET public/certifications/{certId}/evidence/{documentId}/{attachmentId}', () => {
  it('shows a ticked file in place, never as a download, and lets nothing in it run', async () => {
    const storage = blobs();
    const res = await ask(storeOf(), params(), storage);
    expect(res.status).toBe(200);
    expect(res.headers['Content-Type']).toBe('application/pdf');
    expect(res.headers['Content-Disposition']).toBe('inline');
    expect(res.headers['X-Content-Type-Options']).toBe('nosniff');
    expect(res.headers['Content-Security-Policy']).toContain('sandbox');
    expect(res.headers['Content-Security-Policy']).toContain("frame-ancestors 'none'");
    expect(res.headers['Cache-Control']).toBe('no-store');
    expect(storage.readBlobForDelivery).toHaveBeenCalledWith('content', `doc-vault/${DOC}/file-a.pdf`);
  });

  it.each([
    ['a file that is not ticked', storeOf(), params({ attachmentId: OTHER })],
    ['a file of a certification that is not displayed', storeOf({ certs: [cert({ display: false })] }), params()],
    ['a certification that does not exist', storeOf(), params({ certId: 'cert-none' })],
    ['a file the certification does not list', storeOf(), params({ attachmentId: '2_file-c' })],
    [
      'a file whose document is in the bin',
      storeOf({ vault: [vaultDoc({ deletedAt: '2026-01-01T00:00:00Z' }), vaultFile(FILE)] }),
      params(),
    ],
    [
      'a kind a browser cannot show',
      storeOf({ vault: [vaultDoc(), vaultFile(FILE, { kind: 'docx' })] }),
      params(),
    ],
    ['an id that is not an id', storeOf(), params({ certId: '../cert-a' })],
  ])('answers the same 404 for %s, and reads no bytes', async (_what, store, asked) => {
    const storage = blobs();
    const res = await ask(store, asked, storage);
    expect(res.status).toBe(404);
    expect(JSON.parse(res.body)).toEqual({ error: 'Not found' });
    expect(storage.readBlobForDelivery).not.toHaveBeenCalled();
  });

  it('closes at once when the tick is taken off, with no publish', async () => {
    const store = storeOf();
    expect((await ask(store, params())).status).toBe(200);
    const stored = await store.readDoc('certifications', 'cert-a');
    stored.evidenceFiles = [ref(FILE), ref(OTHER)];
    expect((await ask(store, params())).status).toBe(404);
  });

  it('answers 404 when the bytes are gone, and 500 with no detail when storage fails', async () => {
    const gone = { readBlobForDelivery: vi.fn(async () => null) };
    expect((await ask(storeOf(), params(), gone)).status).toBe(404);
    const broken = { readBlobForDelivery: vi.fn(async () => Promise.reject(new Error('secret path'))) };
    const res = await ask(storeOf(), params(), broken);
    expect(res.status).toBe(500);
    expect(res.body).not.toContain('secret path');
  });
});

describe('prerequisites', () => {
  it('keeps each id once, in order, never its own, at most twenty', () => {
    expect(cleanPrerequisites(['cert-b', 'cert-a', 'cert-b', ' cert-c ', '', 7, 'bad id'], 'cert-a')).toEqual([
      'cert-b',
      'cert-c',
    ]);
    const many = Array.from({ length: 30 }, (_, i) => `cert-${i}`);
    expect(cleanPrerequisites(many, 'cert-a')).toHaveLength(20);
    expect(cleanPrerequisites('cert-b')).toEqual([]);
  });

  it('is cleaned by a save, which cannot link a certification to itself', () => {
    const { value } = validateCertification({ prerequisites: ['cert-a', 'cert-b'] }, { id: 'cert-a' });
    expect(value.prerequisites).toEqual(['cert-b']);
  });
});

describe('who may tick a vault document for the public site', () => {
  it('is asked only when a document becomes public that was not', () => {
    const before = [ref(FILE, { public: true }), ref(OTHER)];
    expect(makesDocumentPublic(before, before)).toBe(false);
    expect(makesDocumentPublic([ref(FILE), ref(OTHER)], before)).toBe(false);
    expect(makesDocumentPublic([ref(FILE, { public: true }), ref(OTHER, { public: true })], before)).toBe(true);
    expect(makesDocumentPublic([ref(FILE, { public: true })], undefined)).toBe(true);
  });
});

describe('the published list', () => {
  const publish = async (certs, vault) => {
    const store = storeOf({ certs, vault });
    const handlers = createSnapshotPublishHandlers({
      guard: { requireRole: async () => ({ user: {} }) },
      store,
      log: { warn: vi.fn() },
    });
    await handlers.publishSnapshots(['certifications']);
    return store.upsertDoc.mock.calls[0][1].items;
  };

  it('carries ticked evidence and the prerequisites that are themselves shown, and nothing else', async () => {
    const items = await publish([
      cert({ prerequisites: ['cert-b', 'cert-hidden', 'cert-deleted', 'cert-a'] }),
      { id: 'cert-b', name: 'Example Certification B', display: true },
      { id: 'cert-hidden', name: 'Hidden', display: false, evidenceFiles: [ref(FILE, { public: true })] },
    ]);
    expect(items.map((item) => item.id)).toEqual(['cert-a', 'cert-b']);
    const [a, b] = items;
    expect(a.prerequisites).toEqual(['cert-b']);
    expect(a.evidence.map((entry) => entry.type)).toEqual(['link', 'document']);
    expect(b).not.toHaveProperty('prerequisites');
    expect(b).not.toHaveProperty('evidence');
    const text = JSON.stringify(items);
    expect(text).not.toContain('Private link');
    expect(text).not.toContain(OTHER);
    expect(text).not.toContain('evidenceFiles');
    expect(text).not.toContain('blobPath');
    expect(text).not.toContain('doc-vault/');
  });
});
