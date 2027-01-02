/**
 * delete.js: POST cms/old-articles/delete, which deletes the records the
 * owner ticked in the check of the older article store (ADR 0064, step 3).
 * super_admin, and closed to every agent key, like the check.
 *
 * Permanent: the older store has no trash. So each record is deleted only as
 * the check showed it. The caller sends the record's id and the version the
 * check read, and a record that changed since is left alone. A record that
 * is already gone counts as deleted, so a request can be sent again after a
 * lost answer. Each delete writes one row in the audit log
 * (`admin_audit_logs`, kept 90 days) first; no row, no delete. Rows are only
 * ever added: a delete that then did not happen adds a second row saying so.
 *
 * Pictures are not touched, and neither is any article that names the record.
 */
import { recordMutationAudit } from '../../audit.js';
import { isPreconditionFailed } from '../../cosmos-precondition.js';
import { readJsonBodyWithin } from '../../http/bounded-body.js';
import { errorFacts, errorResponse } from '../../http/error-response.js';
import { HEADERS, OLD_ARTICLES_ROLE } from './handler.js';

/** Records in one request. The page sends as many requests as it needs. */
export const DELETE_AT_ONCE = 25;
const MAX_BYTES = 32_000;
const SIDE_BY_SIDE = 5;

const answer = (status, body) => ({ status, headers: HEADERS, body: JSON.stringify(body) });
const isText = (value, most) => typeof value === 'string' && value.length > 0 && value.length <= most;

/** The records asked for, or null when the request is not one this route takes. */
function recordsIn({ records }) {
  if (!Array.isArray(records) || records.length < 1 || records.length > DELETE_AT_ONCE) return null;
  if (!records.every((record) => isText(record?.id, 1024) && isText(record.version, 200))) return null;
  if (new Set(records.map((record) => record.id)).size !== records.length) return null;
  return records;
}

/** Adds one row to the audit log, and answers whether it was saved. */
async function writeRow({ store, actor, log }, { action, id, details }) {
  let written = false;
  const upsertDoc = async (container, row) => {
    await store.upsertDoc(container, row);
    written = true;
  };
  await recordMutationAudit({ upsertDoc }, {
    action,
    actor,
    resource: `blogs:${id}`,
    details: { ...details, from: 'old-article-store' },
    context: log,
  });
  return written;
}

/** What a delete that threw means for the record. `details` is set once its first audit row is saved. */
async function endAfterError(ctx, { id, details }, error) {
  if (error?.code === 404) return 'deleted';
  const changed = isPreconditionFailed(error);
  const outcome = changed ? 'not deleted: changed since' : 'not confirmed';
  if (details) await writeRow(ctx, { action: 'blog_not_deleted', id, details: { ...details, outcome } });
  if (changed) return 'changed';
  ctx.log.warn?.(`[oldArticles] a delete failed: ${errorFacts(error)}`);
  return 'failed';
}

/** One record: 'deleted', 'changed' when it is not what the check read, or 'failed'. */
async function deleteOne(ctx, { id, version }) {
  let details = null;
  try {
    const doc = await ctx.store.readDoc('blogs', id, id);
    if (doc?._etag !== version) return doc ? 'changed' : 'deleted';
    const about = { title: String(doc.Title || doc.title || '').slice(0, 200) };
    if (!(await writeRow(ctx, { action: 'blog_deleted', id, details: about }))) return 'failed';
    details = about;
    await ctx.store.deleteDocIfMatch('blogs', id, version, id);
    return 'deleted';
  } catch (error) {
    return endAfterError(ctx, { id, details }, error);
  }
}

/** Answers `{ ok, deleted, changed, failed }`, each a list of the ids sent. */
export function createOldArticlesDeleteHandler({ guard, store }) {
  return async function deleteOldArticles(request, context) {
    const auth = await guard.requireRole(request, OLD_ARTICLES_ROLE);
    if (auth.error) return auth.error;
    try {
      const read = await readJsonBodyWithin(request, MAX_BYTES);
      const records = read.tooLarge ? null : recordsIn(read.body);
      if (!records) {
        return answer(400, { error: `Send 1 to ${DELETE_AT_ONCE} records, each once, with its id and version.`, code: 'records_invalid' });
      }
      const result = { ok: true, deleted: [], changed: [], failed: [] };
      for (let at = 0; at < records.length; at += SIDE_BY_SIDE) {
        const group = records.slice(at, at + SIDE_BY_SIDE);
        const ends = await Promise.all(group.map((record) => deleteOne({ store, actor: auth.user, log: context }, record)));
        ends.forEach((end, index) => result[end].push(group[index].id));
      }
      return answer(200, result);
    } catch (error) {
      const failed = errorResponse(context, 'The old records could not be deleted.', error, 500, request);
      return { ...failed, headers: { ...failed.headers, ...HEADERS } };
    }
  };
}
