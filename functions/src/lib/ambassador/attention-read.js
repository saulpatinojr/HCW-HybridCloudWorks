/**
 * The reads behind ambassadorAttention (attention.js): the programs, their
 * applications (a program's state is worked out from its application), and this year's evidence. Bounded
 * and projected; deleted rows are left out by the query and again by the
 * pure step, so either alone is enough.
 *
 * A missing `ambassador` container (not provisioned yet) reads as empty, the
 * way every Dashboard source treats it, and is reported as `missing`: the
 * Telegram sync must not read "nothing to remind" from a list it could not
 * read, or it would remove every Ambassador row (review of #1894).
 */
import { CONTAINER } from "./model.js";
import { ambassadorAttention } from "./attention.js";
import { isContainerMissing } from "../calendar/collectors.js";
import { overlayLiveSource } from "./live-source.js";

/**
 * Rows read per kind, newest change first. The lists hold tens of rows today;
 * the cap keeps a bad day bounded, and `truncated` says when it was reached.
 */
export const ATTENTION_READ_LIMIT = 500;

const NOT_DELETED =
  "(NOT IS_DEFINED(c.softDeletedAt) OR IS_NULL(c.softDeletedAt))";

/** A sentinel for "the container is not there", kept apart from an empty list. */
const MISSING = Symbol("missing");

async function rows(store, query, parameters) {
  try {
    return (await store.queryDocs(CONTAINER, query, parameters)) || [];
  } catch (error) {
    if (isContainerMissing(error)) return MISSING;
    throw error;
  }
}

/**
 * The evidence dated this year, each linked row by its record's date as it
 * reads now (live-source.js): a certification whose date was corrected is
 * counted in the year it now names. No caller is checked here: this read
 * is the site's own (the Dashboard list and the reminders timer), and only
 * dates leave it.
 */
export async function evidenceThisYear(store, stored, since, log = null) {
  const rows = await overlayLiveSource({ store, log }, stored);
  return rows.filter((row) => String(row.date || "") >= since);
}

/**
 * @param {{ queryDocs: Function, readDoc: Function }} store
 * @param {string} today YYYY-MM-DD (UTC)
 * @param {{ log?: object|null }} [options] where a source that could not be read is written down
 * @returns {Promise<{ items: ReturnType<typeof ambassadorAttention>, truncated: boolean, missing: boolean }>}
 */
export async function readAmbassadorAttention(store, today, { log = null } = {}) {
  const limit = ATTENTION_READ_LIMIT;
  const since = `${today.slice(0, 4)}-01-01`;
  const read = await Promise.all([
    rows(
      store,
      `SELECT TOP ${limit} c.id, c.name, c.enabled, c.membershipStatus, c.joining, c.upkeep, c.reminders, c.applicationWindow, c.softDeletedAt FROM c WHERE c.docType = 'program' AND ${NOT_DELETED} ORDER BY c._ts DESC`,
      [],
    ),
    rows(
      store,
      `SELECT TOP ${limit} c.id, c.programId, c.title, c.status, c.stateModel, c.standing, c.updatedAt, c.submissionDeadline, c.deadlineFromProgram, c.startDate, c.renewalDate, c.expirationDate, c.softDeletedAt FROM c WHERE c.docType = 'application' AND ${NOT_DELETED} ORDER BY c._ts DESC`,
      [],
    ),
    // Upkeep counts the current quarter or year; both start on or after 1 January.
    // A row linked to a record on another Page is read whatever date it
    // stores, because its date is the record's (evidenceThisYear, above).
    // Only the three Pages a row can be linked to (import-readers.js
    // IMPORT_READERS): a row from a pasted file has an id too, but no record.
    rows(
      store,
      `SELECT TOP 2000 c.id, c.date, c.programIds, c.sourceModule, c.sourceId, c.softDeletedAt FROM c WHERE c.docType = 'evidence' AND (c.date >= @since OR (IS_DEFINED(c.sourceId) AND NOT IS_NULL(c.sourceId) AND c.sourceModule IN ('speaking', 'certifications', 'content'))) AND ${NOT_DELETED} ORDER BY c._ts DESC`,
      [{ name: "@since", value: since }],
    ),
  ]);
  const missing = read.includes(MISSING);
  const [programs, applications, stored] = read.map((list) =>
    list === MISSING ? [] : list,
  );
  const evidence = await evidenceThisYear(store, stored, since, log);
  return {
    missing,
    items: ambassadorAttention({ programs, applications, evidence, today }),
    truncated:
      programs.length >= limit ||
      applications.length >= limit ||
      stored.length >= 2000,
  };
}
