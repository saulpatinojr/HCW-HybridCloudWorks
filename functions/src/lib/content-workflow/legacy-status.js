/**
 * The clean-up for an old status label on published pieces: it removes any
 * old text label other than `Live` from a piece that is on the site. `Draft`
 * is the usual one.
 *
 * Content records carry two ways of saying where a piece is: the newer
 * `contentStatus` and `Live`, which every screen and the public site go by,
 * and an older capitalised field, `Status`. Going live removes `Status`
 * today (cms/content-status.js applyStatusPublished), but a piece that went
 * live before that rule can still say `Status: 'Draft'` while it is on the
 * site. The field does not hide such a piece (the public rule reads `Status`
 * only for the word `Live`, public-read-rules.js isPublicDocument), but it is
 * wrong, and the public list answers with it (LIST_PROJECTION).
 *
 * One route, a dry run unless asked otherwise:
 *
 *   POST /api/cleanLegacyStatusLabels              lists what it would change
 *   POST /api/cleanLegacyStatusLabels { apply: true }  removes the field
 *
 * It removes that one field and nothing else: no stage, date, text or flag
 * changes. Each write carries the version of the record that was read
 * (`ifMatch`), so a piece someone changed in the meantime is skipped and left
 * for the next run, never overwritten. A second run finds nothing to do.
 *
 * For each piece the field is removed first and its audit row written
 * second. If the audit write fails, the label is put back on that piece
 * (`putLabelBack`), the run stops there and the call answers 500; a rerun
 * takes that piece and the rest.
 */
import { isAgentUser } from '../agent-content/agent-keys.js';
import { isPreconditionFailed } from '../cosmos-precondition.js';
import { SQL_PUBLIC_DOCUMENT, isPublicDocument } from '../public-read-rules.js';
import { auditRow, json, readBody, workflowFailure } from './shared.js';

/** The old field this clean-up removes. */
export const LEGACY_STATUS_FIELD = 'Status';

/** The one value of the old field that agrees with a piece being on the site. */
const AGREES_WITH_PUBLISHED = 'Live';

/** The most pieces one call reads and changes; a call that reaches it says so, and the next call takes the rest. */
export const LEGACY_STATUS_CLEANUP_MAX = 200;

/** The role that may run it: the same as the other Live Pages actions that change a published record (softDeleteLivePage, unpublishContentToInspected). */
export const LEGACY_STATUS_CLEANUP_ROLE = 'publisher';

export const LEGACY_STATUS_AUDIT_ACTION = 'content_legacy_status_removed';

/** The most characters of the removed label an audit row keeps. */
export const REMOVED_VALUE_MAX = 100;

const CONTAINER = 'content';

/** What is read of each piece: what names it in a list, what the public rule reads, and its version. No body text. */
const FIELDS = [
  'id',
  'title',
  'Title',
  'slug',
  'Slug',
  'type',
  'contentType',
  'Live',
  'Status',
  'contentStatus',
  'softDeletedAt',
  'softDeleteExpiresAt',
  '_etag',
]
  .map((name) => `c["${name}"]`)
  .join(', ');

const WHERE_LABELLED = `IS_STRING(c["${LEGACY_STATUS_FIELD}"]) AND c["${LEGACY_STATUS_FIELD}"] != "${AGREES_WITH_PUBLISHED}"`;

/**
 * The most labelled rows one call reads before it holds each to the public
 * rule. SQL_PUBLIC_DOCUMENT is written wide on purpose (it lets through every
 * piece whose `contentStatus` is a list, which the rule may then refuse), so
 * the read is wider than the cap: rows the rule refuses cannot use up the
 * cap's places and hide real ones behind them.
 */
export const LEGACY_STATUS_READ_WINDOW = 1000;

/** One more than the window is asked for, so a read that was cut short is known without a second read. */
export const LEGACY_STATUS_QUERY = `SELECT TOP ${LEGACY_STATUS_READ_WINDOW + 1} ${FIELDS} FROM c WHERE ${WHERE_LABELLED} AND ${SQL_PUBLIC_DOCUMENT}`;

/** The most rows read to count the pieces a visitor can open; past it the count is answered as not known. */
export const PUBLISHED_READ_WINDOW = 5000;

/** Only what the public rule reads of each piece, so the rows are small. */
const RULE_FIELDS = ['Live', 'Status', 'contentStatus', 'softDeletedAt', 'softDeleteExpiresAt']
  .map((name) => `c["${name}"]`)
  .join(', ');

/**
 * The pieces a visitor may be able to open, for the "already clean" count.
 * Rows, not a COUNT: the SQL is wider than the rule, so each row is held to
 * `isPublicDocument` before it is counted.
 */
export const PUBLISHED_ROWS_QUERY = `SELECT TOP ${PUBLISHED_READ_WINDOW + 1} ${RULE_FIELDS} FROM c WHERE ${SQL_PUBLIC_DOCUMENT}`;

/**
 * True for a piece a visitor can open whose old `Status` field holds text
 * other than `Live`. The query narrows the read; this is the rule each row is
 * held to before anything is listed or written.
 */
export function carriesStaleLabel(doc) {
  const label = doc?.[LEGACY_STATUS_FIELD];
  return typeof label === 'string' && label !== AGREES_WITH_PUBLISHED && isPublicDocument(doc);
}

const firstText = (...values) => values.find((value) => typeof value === 'string' && value) || '';

/** One piece as the answer lists it: what the admin content lists show to name a piece, and the stale label. */
const listed = (doc) => ({
  id: doc.id,
  title: firstText(doc.title, doc.Title),
  slug: firstText(doc.slug, doc.Slug),
  container: CONTAINER,
  type: firstText(doc.type, doc.contentType),
  contentStatus: typeof doc.contentStatus === 'string' ? doc.contentStatus : null,
  legacyStatus: doc[LEGACY_STATUS_FIELD],
});

const asksToApply = (request, body) =>
  body?.apply === true || request.query?.get?.('apply') === 'true';

const rowsOf = (answer) => (Array.isArray(answer) ? answer : []);

/**
 * The pieces to clean, at most the cap, and whether more may be left for
 * another call: more were found than the cap takes, or the read itself was
 * cut short at its window, so pieces past it were never looked at.
 */
async function readStale(store) {
  const rows = rowsOf(await store.queryDocs(CONTAINER, LEGACY_STATUS_QUERY, []));
  const stale = rows.filter(carriesStaleLabel);
  return {
    pieces: stale.slice(0, LEGACY_STATUS_CLEANUP_MAX),
    capReached: stale.length > LEGACY_STATUS_CLEANUP_MAX || rows.length > LEGACY_STATUS_READ_WINDOW,
  };
}

/**
 * Published pieces that do not carry the stale label: every piece a visitor
 * can open (by `isPublicDocument`, the same rule the found ones were held
 * to), less the ones found. Null, meaning not known, when the cap was
 * reached (the number found is then not all of them) or when the count's own
 * read was cut short at its window.
 */
async function countAlreadyClean(store, found, capReached) {
  if (capReached) return null;
  const rows = rowsOf(await store.queryDocs(CONTAINER, PUBLISHED_ROWS_QUERY, []));
  if (rows.length > PUBLISHED_READ_WINDOW) return null;
  return Math.max(0, rows.filter(isPublicDocument).length - found);
}

/**
 * Remove the field from one piece, under the version that was read. Answers
 * `{ outcome: 'changed', etag }` (the piece's version after the write), or
 * `{ outcome: 'skipped' }` when the piece changed since it was read (the
 * database's 412) or carries no version to guard the write with. A skipped
 * piece is not read again here: the next run reads it fresh and decides again.
 */
async function removeLabel(store, doc) {
  if (!doc._etag) return { outcome: 'skipped' };
  try {
    // `undefined` is how patchDoc deletes a field (cosmos-client.js).
    const after = await store.patchDoc(
      CONTAINER,
      doc.id,
      { [LEGACY_STATUS_FIELD]: undefined },
      { ifMatch: doc._etag }
    );
    return { outcome: 'changed', etag: after?._etag };
  } catch (error) {
    if (isPreconditionFailed(error)) return { outcome: 'skipped' };
    throw error;
  }
}

/**
 * Put the label back on a piece whose audit row could not be written, so the
 * next run finds the piece again and does both steps. The piece and its audit
 * row live in two containers and no single write covers both, so this is the
 * repair: without it the piece would stay changed with no audit row, and no
 * later run would look at it.
 *
 * Guarded by the version the removal left, so a piece someone saved in the
 * meantime is not written over. It never throws: if it cannot put the label
 * back (no version, the piece changed, or the write failed), the piece stays
 * changed without its audit row, and the caller's error is the one reported.
 */
async function putLabelBack(store, doc, etag) {
  if (!etag) return;
  try {
    await store.patchDoc(
      CONTAINER,
      doc.id,
      { [LEGACY_STATUS_FIELD]: doc[LEGACY_STATUS_FIELD] },
      { ifMatch: etag }
    );
  } catch {
    // Nothing more can be done here; the audit failure is what gets reported.
  }
}

/** The audit row for one changed piece: which piece and which field, and no title. */
const removalAudit = (uuid, { user, request, doc, nowIso }) =>
  auditRow(uuid, {
    action: LEGACY_STATUS_AUDIT_ACTION,
    user,
    request,
    details: {
      contentId: doc.id,
      field: LEGACY_STATUS_FIELD,
      // Cut short: the old field was never checked, so it could hold anything.
      removedValue: String(doc[LEGACY_STATUS_FIELD]).slice(0, REMOVED_VALUE_MAX),
    },
    contentId: doc.id,
    contentTitle: null,
    nowIso,
  });

/** Write the audit row for a changed piece; if that fails, put the label back and pass the failure on. */
async function recordRemoval({ store, now, uuid }, { doc, etag, user, request }) {
  const nowIso = now().toISOString();
  try {
    await store.upsertDoc('admin_audit_logs', removalAudit(uuid, { user, request, doc, nowIso }));
  } catch (error) {
    await putLabelBack(store, doc, etag);
    throw error;
  }
}

async function applyCleanup(deps, { pieces, user, request }) {
  const outcomes = [];
  for (const doc of pieces) {
    const { outcome, etag } = await removeLabel(deps.store, doc);
    if (outcome === 'changed') await recordRemoval(deps, { doc, etag, user, request });
    outcomes.push({ ...listed(doc), outcome });
  }
  return outcomes;
}

/**
 * POST /api/cleanLegacyStatusLabels — publisher; a dry run unless the body
 * says `{ "apply": true }` (or the address ends `?apply=true`).
 *
 * Both answers carry `field`, `cap`, `capReached`, `found`, `alreadyClean`
 * (null when it is not known) and `items`. The dry run adds nothing and writes nothing. An apply adds
 * `changed` and `skipped`, and each item's `outcome`.
 */
export async function cleanLegacyStatusLabels({ guard, store, now, uuid }, request, context) {
  const auth = await guard.requireRole(request, LEGACY_STATUS_CLEANUP_ROLE);
  if (auth.error) return auth.error;
  const { user } = auth;
  // An agent key (an API key an outside agent signs in with) has no row for
  // this route in its table (agent-content/admin-access.js), so the guard
  // refuses it first. This is the same answer if that table ever changes.
  if (isAgentUser(user)) {
    return json(403, { error: 'This clean-up is run by a person signed in to the admin portal.' });
  }

  try {
    const apply = asksToApply(request, await readBody(request));
    const { pieces, capReached } = await readStale(store);
    const alreadyClean = await countAlreadyClean(store, pieces.length, capReached);
    const base = {
      success: true,
      dryRun: !apply,
      field: LEGACY_STATUS_FIELD,
      cap: LEGACY_STATUS_CLEANUP_MAX,
      capReached,
      found: pieces.length,
      alreadyClean,
    };
    if (!apply) return json(200, { ...base, items: pieces.map(listed) });

    const items = await applyCleanup({ store, now, uuid }, { pieces, user, request });
    const tally = (outcome) => items.filter((item) => item.outcome === outcome).length;
    return json(200, { ...base, changed: tally('changed'), skipped: tally('skipped'), items });
  } catch (error) {
    return workflowFailure(
      context,
      'cleanLegacyStatusLabels',
      error,
      'Failed to clean the legacy status labels',
      request
    );
  }
}
