/**
 * certifications/public-evidence.js — the evidence of a certification that a
 * visitor may see (owner decision 2026-12-26: "only items I tick").
 *
 * A certification's evidence is private: its links, and its documents kept in
 * the Doc Vault, whose own routes all need the publisher role. This file is
 * the one way out, and it lets out exactly what the owner ticked:
 *
 *   - a link row with `public: true`, as its label and address;
 *   - a Doc Vault file with `public: true`, as its name and kind in the
 *     public list, and its bytes through the one anonymous route below.
 *
 * Every request for a file is checked against the records as they are at
 * that moment, never against the published list: the certification is
 * displayed, that exact reference is on it and ticked, the vault document is
 * not in the bin, and the file is a kind a browser can show. So unticking a
 * document, hiding the certification or binning the document closes the file
 * at once, with no publish. Every refusal is the same 404 with no detail, so
 * the route says nothing about what the vault holds.
 *
 * A file is sent to be looked at, never as a download, with a policy that
 * lets nothing in it run or load anything. A browser that can show a file
 * can also save it; the tick is the control, and the page shows no download
 * button.
 *
 * Nothing here logs an id, a name or a path.
 */
import { cleanEvidenceLinks } from '../admin-crud/cert-values.js';
import { cleanEvidenceFiles } from '../admin-crud/cert-evidence-files.js';
import {
  ATTACHMENT_CONTAINER,
  ATTACHMENT_ID_PATTERN,
  attachmentDocId,
  isVaultBlobPath,
} from '../doc-vault/attachment-file.js';
import { ATTACHMENT_KINDS } from '../doc-vault/file-kinds.js';
import { CONTAINER as VAULT, DOC_TYPES, DOCUMENT_ID_PATTERN } from '../doc-vault/model.js';
import { errorFacts } from '../http/error-response.js';
import { getFirst } from '../snapshots-values.js';

/**
 * The kinds of file a browser shows inside a page. An Office file or an
 * HEIC picture cannot be shown, so it cannot be made public; the editor says
 * to save it as a PDF.
 */
export const VIEWABLE_KINDS = Object.freeze(['pdf', 'png', 'jpg', 'gif', 'webp', 'txt']);

const NOT_FOUND = Object.freeze({
  status: 404,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  body: JSON.stringify({ error: 'Not found' }),
});

const isDisplayed = (cert) => getFirst(cert || {}, ['display', 'Display']) === true;

/** The Doc Vault files a certification has ticked for the public site, as their references. */
export function publicFileRefs(cert) {
  return cleanEvidenceFiles(cert?.evidenceFiles)
    .filter((entry) => entry.public === true && entry.vault.attachmentId)
    .map((entry) => entry.vault);
}

/** The links a certification has ticked for the public site, as `{ label, url }`. */
export function publicLinks(cert) {
  return cleanEvidenceLinks(cert?.evidence)
    .filter((link) => link.public === true)
    .map(({ label, url }) => ({ label, url }));
}

/**
 * The stored file a reference names, when a visitor may be shown it: the
 * vault document exists and is not in the bin, the file is on it, its bytes
 * are in the vault's own folder and it is a viewable kind. Null otherwise.
 */
export async function readViewableFile(store, { documentId, attachmentId }) {
  const itemId = validItemId(documentId, attachmentId);
  if (!itemId) return null;
  const [doc, item] = await Promise.all([
    store.readDoc(VAULT, documentId, documentId),
    store.readDoc(VAULT, itemId, itemId),
  ]);
  if (!isKeptDocument(doc) || !isFileOf(item, documentId, attachmentId)) return null;
  return { name: String(item.name || 'Document'), kind: item.kind, blobPath: item.blobPath };
}

/** The stored item's id for a file reference, or null when either id is not an id. */
function validItemId(documentId, attachmentId) {
  const wellFormed =
    DOCUMENT_ID_PATTERN.test(String(documentId)) && ATTACHMENT_ID_PATTERN.test(String(attachmentId));
  return wellFormed ? attachmentDocId(documentId, attachmentId) : null;
}

/** A vault document that exists and is not in the bin. */
const isKeptDocument = (doc) =>
  Boolean(doc) && doc.docType === DOC_TYPES.document && !doc.deletedAt;

/** A stored file that belongs to exactly this document and slot. */
const belongsTo = (item, documentId, attachmentId) =>
  item.docType === DOC_TYPES.attachment &&
  item.documentId === documentId &&
  item.attachmentId === attachmentId;

/** A stored file of this document, kept in the vault's own folder, of a kind a browser shows. */
const isFileOf = (item, documentId, attachmentId) =>
  Boolean(item) &&
  belongsTo(item, documentId, attachmentId) &&
  isVaultBlobPath(item.blobPath) &&
  VIEWABLE_KINDS.includes(item.kind);

/**
 * What the public list says of one certification's evidence: its ticked
 * links, then its ticked files that can be shown, each with the name the
 * vault gives it today. A file that is gone, binned or not viewable is left
 * out. A vault that cannot be read leaves the files out and keeps the links.
 */
export async function publicEvidenceOf(store, cert, log = null) {
  const links = publicLinks(cert).map((link) => ({ type: 'link', ...link }));
  const files = [];
  for (const ref of publicFileRefs(cert)) {
    try {
      const file = await readViewableFile(store, ref);
      if (file) {
        files.push({
          type: 'document',
          name: file.name,
          kind: file.kind,
          documentId: ref.documentId,
          attachmentId: ref.attachmentId,
        });
      }
    } catch (error) {
      log?.warn?.('[certifications] a public document could not be read', errorFacts(error));
    }
  }
  return [...links, ...files];
}

/** The headers a file is shown with: looked at in place, never run, never kept by a cache. */
function viewHeaders(kind) {
  return {
    'Content-Type': ATTACHMENT_KINDS[kind].contentType,
    // `inline` with no file name: the page names the document, and a name
    // here would only serve a save.
    'Content-Disposition': 'inline',
    'X-Content-Type-Options': 'nosniff',
    // Nothing in the file may run or load anything, and no page may frame it.
    // (The About page reads a PDF or text itself and draws a picture as a
    // picture, so it frames nothing from here.)
    'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'; sandbox",
    'Referrer-Policy': 'no-referrer',
    'X-Robots-Tag': 'noindex, noarchive',
    'Cache-Control': 'no-store',
  };
}

const sameRef = (a, b) => a.documentId === b.documentId && a.attachmentId === b.attachmentId;

const SERVER_ERROR = Object.freeze({
  status: 500,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  body: JSON.stringify({ error: 'The document could not be read.' }),
});

/**
 * The file a request names, when a visitor may be shown it now: the
 * certification is displayed, that exact reference is on it and ticked, and
 * the file itself passes readViewableFile. Null for everything else.
 */
async function tickedFile(store, params) {
  const certId = String(params?.certId || '');
  if (!DOCUMENT_ID_PATTERN.test(certId)) return null;
  const asked = {
    documentId: String(params?.documentId || ''),
    attachmentId: String(params?.attachmentId || ''),
  };
  const cert = await store.readDoc('certifications', certId, certId);
  const ticked = isDisplayed(cert) && publicFileRefs(cert).some((ref) => sameRef(ref, asked));
  return ticked ? readViewableFile(store, asked) : null;
}

/**
 * GET public/certifications/{certId}/evidence/{documentId}/{attachmentId}
 * — one ticked file of a displayed certification, to be looked at.
 * @param {{ store: { readDoc: Function }, blobs: { readBlobForDelivery: Function } }} deps
 */
export function createPublicEvidenceHandlers({ store, blobs }) {
  async function getEvidenceFile(request, context) {
    try {
      const file = await tickedFile(store, request.params);
      const blob = file && (await blobs.readBlobForDelivery(ATTACHMENT_CONTAINER, file.blobPath));
      return blob ? { status: 200, headers: viewHeaders(file.kind), body: blob.body } : NOT_FOUND;
    } catch (error) {
      context?.error?.('[certifications] a public document could not be served', errorFacts(error));
      return SERVER_ERROR;
    }
  }
  return { getEvidenceFile };
}
