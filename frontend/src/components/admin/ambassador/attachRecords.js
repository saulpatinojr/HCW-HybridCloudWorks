/**
 * Attaching records from other Pages to an application (#1951): the pure
 * rules behind AttachRecordsButton.jsx. No React, so attachRecords.test.js
 * pins them without a page.
 *
 * WHAT IS KEPT, AND WHERE. An application does not copy a talk, a
 * certification or a published piece. It keeps `evidenceIds`: references to
 * rows of the Evidence tab. An evidence row for a record from another Page
 * keeps a reference of its own (`sourceModule`, the Page, and `sourceId`,
 * the record's id there) beside a dated snapshot of what the record said
 * when it was recorded. That row is made by the evidence import, which makes
 * one row for one record and never a second.
 *
 * So attaching from another Page is two steps the server already has:
 *
 *   1. the evidence import, for the records chosen. One already recorded is
 *      answered as it is; one not yet recorded is recorded now.
 *   2. a save of the application's `evidenceIds` with those rows added.
 *
 * Nothing is written by this file or by the dialog except through those two.
 */
import { IMPORT_SOURCES, evidenceForApplication } from './ambassadorModel';
import { importedSourceIds } from './evidenceView';

/**
 * The Pages an application can attach from: the ones the evidence import
 * reads. Each is also a record source the picker can list
 * (lib/recordSources.js); attachRecords.test.js fails if one is not.
 */
export const ATTACH_SOURCES = IMPORT_SOURCES;

/** What a record whose evidence row is already attached says in the picker. */
export const ALREADY_ATTACHED = 'already attached';

/**
 * The ids, on their own Page, of the records from one source whose evidence
 * rows are already attached to this application. The picker shows these as
 * "already attached", so the same record is not attached twice.
 */
export function attachedSourceIds(application, evidence, source) {
  return importedSourceIds(evidenceForApplication(application, evidence), source);
}

/**
 * What to attach after the import has answered.
 *
 * The import answers `{ created, existing, missing }`: the rows it recorded
 * just now (whole rows), the ids of rows that were already recorded, and the
 * ids of records it could not find any more.
 *
 * A row recorded just now is attached. A row recorded before is attached
 * only when it is on the Evidence tab's list today: an id that is not there
 * names a row that has since been removed, and attaching it would attach
 * nothing the owner could see. Those are counted as `gone`.
 *
 * @param {{ created?: Array<{ id: string }>, existing?: string[], missing?: string[] }} result
 * @param {Array<{ id: string }>} evidence the Evidence tab's rows as the page holds them
 * @returns {{ attach: string[], recorded: number, gone: number, missing: number }}
 */
export function evidenceToAttach(result, evidence) {
  const listed = new Set((evidence || []).map((item) => item.id));
  const ids = (list) => (Array.isArray(list) ? list : []);
  const created = ids(result?.created)
    .map((row) => row?.id)
    .filter(Boolean);
  const existing = ids(result?.existing).filter(Boolean);
  const stillListed = existing.filter((id) => listed.has(id));
  return {
    attach: [...new Set([...created, ...stillListed])],
    recorded: created.length,
    gone: existing.length - stillListed.length,
    missing: ids(result?.missing).length,
  };
}

/** The application's attached ids with these added, each once, the earlier ones first. */
export function withAttached(application, ids) {
  return [...new Set([...(application?.evidenceIds || []), ...ids])];
}

/**
 * What an attach did, in words, for the message shown afterwards. A part
 * that is zero is left out, except the first.
 */
export function attachSummary({ attach, recorded, gone, missing }) {
  const parts = [`${attach.length} attached`];
  if (recorded) parts.push(`${recorded} recorded on the Evidence tab first`);
  if (missing) parts.push(`${missing} not found any more`);
  if (gone) parts.push(`${gone} not attached: recorded before, then removed from the Evidence tab`);
  return parts.join(' · ');
}
