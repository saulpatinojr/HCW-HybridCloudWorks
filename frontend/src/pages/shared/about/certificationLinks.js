/**
 * The address of one certification on the Certifications page, and of one of
 * its public evidence documents.
 *
 * A certification's window has its own address,
 * `/certifications?certification=<id>`, so it can be linked, shared and
 * reached with the Back button; `&show=` names the view (`evidence` or
 * `prerequisites`; none is the badge). It is a query on `/certifications`
 * and not a path of its own for two reasons: the page under the window keeps
 * its scroll position (a new path scrolls to the top), and a visitor who
 * opens the address directly is served the Certifications page itself.
 *
 * Until 2026-12-26 the list was on the About page and the address was
 * `/about?certification=<id>`; AboutPage.jsx sends such a link on to here.
 */
import { getFunctionsBase } from '@/lib/functionsBase';

/** The page the certification list is on. */
export const CERTIFICATIONS_PATH = '/certifications';

export const CERT_PARAM = 'certification';
export const VIEW_PARAM = 'show';
/** The window's views. `badge` is the default and is not written in the address. */
export const VIEWS = Object.freeze(['badge', 'evidence', 'prerequisites']);

/** The in-site address that opens one certification's window on a view. */
export function certificationHref(id, view = 'badge') {
  const query = new URLSearchParams({ [CERT_PARAM]: String(id) });
  if (view !== 'badge' && VIEWS.includes(view)) query.set(VIEW_PARAM, view);
  return `${CERTIFICATIONS_PATH}?${query}`;
}

/** What the address asks for: `{ id, view }`, or null when it names no certification. */
export function readCertificationLink(searchParams) {
  const id = (searchParams.get(CERT_PARAM) || '').trim();
  if (!id) return null;
  const view = searchParams.get(VIEW_PARAM);
  return { id, view: VIEWS.includes(view) ? view : 'badge' };
}

/** Where one public evidence document is read from. The server answers only for one the owner made public. */
export function evidenceFileUrl(certId, { documentId, attachmentId }) {
  const part = encodeURIComponent;
  return `${getFunctionsBase()}/public/certifications/${part(certId)}/evidence/${part(documentId)}/${part(attachmentId)}`;
}

/**
 * The type each kind is shown as. The page sets it itself, from this fixed
 * list, and never trusts the type a response claims: a document is only ever
 * drawn as a PDF, a picture or plain text.
 */
export const KIND_TYPES = Object.freeze({
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  txt: 'text/plain',
});
