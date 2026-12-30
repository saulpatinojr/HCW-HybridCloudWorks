/**
 * cert-tracker/result-routes.js: the two routes that record how an exam went
 * (#2436, T4a). What each does is in pass.js and fail.js.
 *
 *   POST cms/cert-tracker/{id}/pass   { etag, examDate, voucherId?, saveCertification?, certificationId?,
 *                                       expDate?, renewalDate?, startRenewal? }
 *   POST cms/cert-tracker/{id}/fail   { etag, examDate, voucherId?, retakeFrom? }
 */
import { failRecord } from './fail.js';
import { passRecord } from './pass.js';
import { idOf, readBody, readEtag, reply, viewOf } from './route-kit.js';

/** Several Certifications entries match, so nothing was written and the page asks which one it is. */
const CHOOSE = {
  ok: false,
  code: 'CHOOSE_CERTIFICATION',
  error: 'More than one entry on Certifications has this vendor and exam code. Pick the one this pass belongs to. Nothing was changed yet.',
};

/** The parts of the request both routes read, in the order they are refused. */
async function sent(request, { user, context }) {
  const id = idOf(request);
  const body = await readBody(request);
  return { id, body, etag: readEtag(body), user, context };
}

export async function pass(ctx, request, context, user) {
  const { doc, choose } = await passRecord(ctx, await sent(request, { user, context }));
  if (choose) return reply(409, { ...CHOOSE, certifications: choose });
  return reply(200, { ok: true, item: await viewOf(ctx, doc) });
}

export async function fail(ctx, request, context, user) {
  const { doc } = await failRecord(ctx, await sent(request, { user, context }));
  return reply(200, { ok: true, item: await viewOf(ctx, doc) });
}
