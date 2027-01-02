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
 * (`admin_audit_logs`, kept 90 days) first; no row, no delete.
 *
 * Pictures are not touched, and neither is any article that names the record.
 */
import { AUDIT_CONTAINER, recordMutationAudit } from '../../audit.js';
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

/** The audit row, written before the delete. Null when it could not be: then nothing is deleted. */
async function writeRow({ store, actor, log }, id, doc) {
  let written = false;
  const upsertDoc = async (container, row) => {
    await store.upsertDoc(container, row);
    written = true;
  };
  const row = await recordMutationAudit({ upsertDoc }, {
    action: 'blog_deleted',
    actor,
    resource: `blogs:${id}`,
    details: { title: String(doc.Title || doc.title || '').slice(0, 200), from: 'old-article-store' },
    context: log,
  });
  return written ? row : null;
}

/** Says on the row that the record was not deleted, or that the database gave no answer. */
const correctRow = ({ store, log }, row, outcome) =>
  store
    .upsertDoc(AUDIT_CONTAINER, { ...row, details: { ...row.details, outcome } })
    .catch((error) => log.warn?.(`[oldArticles] an audit row could not be corrected: ${errorFacts(error)}`));

/** What a delete that threw means for the record, said on its audit row too. */
async function endAfterError(ctx, row, error) {
  if (error?.code === 404) return 'deleted';
  const changed = isPreconditionFailed(error);
  if (row) await correctRow(ctx, row, changed ? 'not deleted: changed since' : 'not confirmed');
  if (changed) return 'changed';
  ctx.log.warn?.(`[oldArticles] a delete failed: ${errorFacts(error)}`);
  return 'failed';
}

/** One record: 'deleted', 'changed' when it is not what the check read, or 'failed'. */
async function deleteOne(ctx, { id, version }) {
  let row = null;
  try {
    const doc = await ctx.store.readDoc('blogs', id, id);
    if (doc?._etag !== version) return doc ? 'changed' : 'deleted';
    row = await writeRow(ctx, id, doc);
    // No row, no delete.
    if (row) await ctx.store.deleteDocIfMatch('blogs', id, version, id);
    return row ? 'deleted' : 'failed';
  } catch (error) {
    return endAfterError(ctx, row, error);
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
