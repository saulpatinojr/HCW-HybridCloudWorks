/**
 * handler.js: `GET cms/content/{id}/outputs`, what was made from one piece or
 * points at it, and what a finished piece still lacks. Editor role. It only
 * reads.
 *
 *   { success, contentId, sources: [{ id, read, rows, more }], checklist: [{ id, state }] }
 *
 * AN AGENT KEY IS REFUSED. The answer gathers several Pages at once, one of
 * which (stored recordings) no key may read, and a key can already ask each
 * Page it has the switch for. The key guard refuses the route because
 * agent-content/admin-access.js does not list it; the check here is the
 * second lock.
 *
 * A piece that is not there answers 404 with the code NOT_FOUND. A server
 * from before this route answers 404 with no code, which is how the browser
 * tells the two apart.
 */
import { isAgentUser } from '../../agent-content/agent-keys.js';
import { json } from '../../http/admin-handler.js';
import { errorFacts } from '../../http/error-response.js';
import { within } from '../relation-targets.js';
import { packagingChecklist } from './checklist.js';
import { OUTPUT_READ_MS, readOutputs } from './read.js';

/** An id the database could hold: text, not too long, and none of the four characters it refuses. */
const isUsableId = (id) => /^[^/\\?#]{1,255}$/.test(id);

const refuse = (status, code, error) => json(status, { success: false, code, error });

/** The titles listed are the owner's private records, so no copy is kept on the way. */
const neverCached = (response) => ({
  ...response,
  headers: { ...response.headers, 'Cache-Control': 'private, no-store' },
});

/** The answer for a caller the checks let through. */
async function outputsAnswer(store, id) {
  if (!isUsableId(id)) return refuse(400, 'INVALID', 'id must name a piece of content');
  const piece = await within(OUTPUT_READ_MS, store.readDoc('content', id, id));
  if (!piece) return refuse(404, 'NOT_FOUND', 'No piece of content has that id.');
  const sources = await readOutputs(store, piece);
  return json(200, {
    success: true,
    contentId: id,
    sources,
    checklist: packagingChecklist(piece, sources),
  });
}

/**
 * @param {{ guard: { requireRole: Function }, store: { readDoc: Function, queryDocs: Function } }} deps
 */
export function createPieceOutputsHandler({ guard, store }) {
  return async function pieceOutputs(request, context) {
    const auth = await guard.requireRole(request, 'editor');
    if (auth.error) return auth.error;
    if (isAgentUser(auth.user)) return refuse(403, 'FORBIDDEN', 'Agent keys cannot use this route.');
    try {
      return neverCached(await outputsAnswer(store, String(request.params?.id || '').trim()));
    } catch (error) {
      context.error('pieceOutputs failed:', errorFacts(error));
      return refuse(500, 'READ_FAILED', 'Could not read what was made from this piece.');
    }
  };
}
