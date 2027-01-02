/**
 * handler.js: GET cms/old-articles/check, the read-only check of the older
 * article store (ADR 0064, step 3). super_admin, and closed to every agent
 * key (the key table in lib/agent-content/admin-access.js does not list it).
 *
 * The answer holds titles, dates and reasons, so it is never cached. A log
 * line holds a fixed code and the error's code, and no title, id or text.
 */
import { errorResponse } from '../../http/error-response.js';
import { checkOldArticles } from './check.js';

export const OLD_ARTICLES_ROLE = 'super_admin';

export const HEADERS = { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' };

export function createOldArticlesHandler({ guard, store, check = checkOldArticles }) {
  return async function checkOldStore(request, context) {
    const auth = await guard.requireRole(request, OLD_ARTICLES_ROLE);
    if (auth.error) return auth.error;
    try {
      const result = await check({ store, owner: auth.user?.oid || null, log: context });
      return { status: 200, headers: HEADERS, body: JSON.stringify({ ok: true, ...result }) };
    } catch (error) {
      const failed = errorResponse(context, 'The old article store could not be checked.', error, 500, request);
      return { ...failed, headers: { ...failed.headers, 'Cache-Control': 'private, no-store' } };
    }
  };
}
