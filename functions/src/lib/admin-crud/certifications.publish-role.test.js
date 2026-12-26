/**
 * Who may let a Doc Vault document out through a certification (ADR 0054).
 * Saving a certification needs the editor role; anything that would let a
 * visitor open a document they cannot open today needs the publisher role:
 * a new Public tick, or displaying a hidden certification whose documents
 * are ticked. A save that leaves a ticked document in place is written only
 * if the certification did not change in between. Every fixture is made up.
 */
import { describe, expect, it, vi } from 'vitest';
import { createCertificationHandlers } from './certifications.js';

const file = (attachmentId, extra = {}) => ({
  name: 'Example file',
  vault: { documentId: 'doc-example', attachmentId },
  ...extra,
});
const TICKED = file('0_file-a', { public: true });
const PLAIN = file('0_file-a');

/** A guard that grants the editor role and refuses anything higher. */
const editorOnly = () => ({
  requireRole: vi.fn(async (_request, role) =>
    role === 'editor'
      ? { user: { uid: 'editor-1', role: 'editor' } }
      : { error: { status: 403, jsonBody: { error: 'Forbidden' } } }
  ),
});
const publisher = () => ({
  requireRole: vi.fn(async () => ({ user: { uid: 'publisher-1', role: 'publisher' } })),
});

function setup(guard, stored = null) {
  const store = {
    readDoc: vi.fn(async () => stored),
    upsertDoc: vi.fn(async (_name, doc) => doc),
    patchDoc: vi.fn(async (_name, _id, updates) => ({ ...stored, ...updates })),
  };
  const handlers = createCertificationHandlers({
    guard,
    store,
    storage: {},
    now: () => new Date('2026-12-26T00:00:00Z'),
    uuid: () => 'new-id',
  });
  const context = { error: vi.fn(), warn: vi.fn(), log: vi.fn() };
  const send = (body, id) => {
    const request = { params: id ? { id } : {}, json: async () => body, headers: new Map() };
    return id
      ? handlers.patchCertification(request, context)
      : handlers.createCertification(request, context);
  };
  const wroteCertification = () =>
    store.patchDoc.mock.calls.length > 0 ||
    store.upsertDoc.mock.calls.some(([name]) => name === 'certifications');
  return { store, send, wroteCertification };
}

const stored = (extra = {}) => ({
  id: 'c1',
  name: 'Example Certification',
  display: true,
  _etag: '"v1"',
  ...extra,
});

describe('an editor', () => {
  it('cannot create a certification with a ticked document', async () => {
    const { send, wroteCertification } = setup(editorOnly());
    const res = await send({ name: 'Example Certification', evidenceFiles: [TICKED] });
    expect(res.status).toBe(403);
    expect(wroteCertification()).toBe(false);
  });

  it.each([
    ['tick a document', stored({ evidenceFiles: [PLAIN] }), { evidenceFiles: [TICKED] }],
    ['add a ticked document', stored(), { evidenceFiles: [TICKED] }],
    [
      'point a ticked row at another document',
      stored({ evidenceFiles: [TICKED] }),
      { evidenceFiles: [file('1_file-b', { public: true })] },
    ],
    [
      'display a hidden certification whose document is ticked',
      stored({ display: false, evidenceFiles: [TICKED] }),
      { display: true },
    ],
  ])('cannot %s', async (_what, before, body) => {
    const { send, wroteCertification } = setup(editorOnly(), before);
    const res = await send(body, 'c1');
    expect(res.status).toBe(403);
    expect(wroteCertification()).toBe(false);
  });

  it.each([
    ['change another field of a certification with a ticked document', stored({ evidenceFiles: [TICKED] }), { featured: true }],
    ['untick a document', stored({ evidenceFiles: [TICKED] }), { evidenceFiles: [PLAIN] }],
    ['hide a certification with a ticked document', stored({ evidenceFiles: [TICKED] }), { display: false }],
    ['add a document that is not ticked', stored(), { evidenceFiles: [PLAIN] }],
    ['tick a link', stored(), { evidence: [{ label: 'Page', url: 'https://example.com/p', public: true }] }],
    ['list a prerequisite', stored(), { prerequisites: ['c2'] }],
  ])('can %s', async (_what, before, body) => {
    const { send, wroteCertification } = setup(editorOnly(), before);
    const res = await send(body, 'c1');
    expect(res.status).toBe(200);
    expect(wroteCertification()).toBe(true);
  });
});

describe('a publisher', () => {
  it('can tick a document, on a new certification and on a stored one', async () => {
    const created = setup(publisher());
    expect((await created.send({ name: 'Example Certification', evidenceFiles: [TICKED] })).status).toBe(200);
    const patched = setup(publisher(), stored({ evidenceFiles: [PLAIN] }));
    const res = await patched.send({ evidenceFiles: [TICKED] }, 'c1');
    expect(res.status).toBe(200);
    expect(patched.store.patchDoc.mock.calls[0][2].evidenceFiles).toEqual([TICKED]);
  });
});

describe('a save that leaves a ticked document on the certification', () => {
  it('is written only if the certification has not changed since it was read', async () => {
    const { store, send } = setup(editorOnly(), stored({ evidenceFiles: [TICKED] }));
    await send({ featured: true }, 'c1');
    expect(store.patchDoc.mock.calls[0][3]).toEqual({ ifMatch: '"v1"' });
  });

  it('answers 409, and says to reload, when it changed in between', async () => {
    // The publisher unticked the document after this save read the certification.
    const { store, send } = setup(editorOnly(), stored({ evidenceFiles: [TICKED] }));
    store.patchDoc.mockRejectedValue(Object.assign(new Error('precondition'), { code: 412, statusCode: 412 }));
    const res = await send({ evidenceFiles: [TICKED] }, 'c1');
    expect(res.status).toBe(409);
    expect(JSON.parse(res.body ?? JSON.stringify(res.jsonBody)).error).toMatch(/Reload it and save again/);
  });

  it('puts no condition on a save of a certification with nothing ticked', async () => {
    const { store, send } = setup(editorOnly(), stored({ evidenceFiles: [PLAIN] }));
    await send({ featured: true }, 'c1');
    expect(store.patchDoc.mock.calls[0][3]).toEqual({});
  });
});
