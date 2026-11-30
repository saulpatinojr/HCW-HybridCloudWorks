/**
 * Attaching records from other Pages to an application (#1951): the pure
 * rules behind AttachRecordsButton.jsx and useAttachRecords.js. No React, so
 * attachRecords.test.js pins them without a page.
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
import {
  IMPORT_SOURCES,
  evidenceCountsToward,
  evidenceForApplication,
  evidenceRelevant,
} from './ambassadorModel';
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
 * The words of the messages "Attach from Pages" shows, in one place so the
 * page's writes (useAmbassadorData.js) and the hook that runs the two steps
 * (useAttachRecords.js) say the same things.
 *
 *   finished     the title when it is done; the detail is attachSummary
 *   notRecorded  step 1 was refused: nothing was recorded or attached
 *   notAttached  step 1 is done and step 2 is not: the title
 *   attachAgain  what to do then: the detail
 *   saving       step 2 could not start, because the application is being saved
 */
export const ATTACH_WORDS = Object.freeze({
  finished: 'Attach finished',
  notRecorded: 'Could not attach',
  notAttached: 'Recorded, but not attached yet',
  attachAgain: 'The items are on the Evidence tab. Press Attach again to attach them.',
  saving:
    'The application is being saved, so the items were not attached. They are on the Evidence tab. Press Attach again in a moment.',
});

/**
 * What to do when the items are recorded and not attached, with the
 * server's own reason after it when it gave one.
 */
export const attachAgainWords = (reason) =>
  reason ? `${ATTACH_WORDS.attachAgain} (${reason})` : ATTACH_WORDS.attachAgain;

/**
 * The ids, on their own Page, of the records from one source whose evidence
 * rows are already attached to this application. The picker shows these as
 * "already attached", so the same record is not attached twice.
 */
export function attachedSourceIds(application, evidence, source) {
  return importedSourceIds(evidenceForApplication(application, evidence), source);
}

const listOf = (value) => (Array.isArray(value) ? value : []);

/**
 * What to attach after the import has answered.
 *
 * The import answers `{ created, existing, missing }`: the rows it recorded
 * just now (whole rows), the ids of rows that were already recorded, and the
 * ids of records it could not find any more. The page adds `evidence`: the
 * Evidence tab's rows as they were read again right after the import.
 *
 * A row recorded just now is attached. A row recorded before is attached
 * when it is in that fresh list. An id that is not there names a row that
 * has been removed since it was recorded, and attaching it would attach
 * nothing the owner could see; those are counted as `gone`. The fresh list
 * is what is asked, not the list the page was drawn with: a row recorded on
 * another device a minute ago is in the first and not in the second.
 *
 * When the list could not be read again (`evidence` is null) nothing can be
 * judged gone, so every row the import named is attached.
 *
 * `elsewhere` counts the rows attached that are filed under another program
 * only. They are attached all the same; the checklist lists them apart
 * (notOnChecklist, below) and the message says how to change that.
 *
 * @param {{ created?: Array<{ id: string }>, existing?: string[], missing?: string[], evidence?: Array<object>|null }} result
 * @param {{ id: string, parentProgramId?: string }} [program] the application's program
 * @returns {{ attach: string[], recorded: number, gone: number, missing: number, elsewhere: number }}
 */
export function evidenceToAttach(result, program) {
  const fresh = Array.isArray(result?.evidence) ? result.evidence : null;
  const byId = new Map(listOf(fresh).map((item) => [item.id, item]));
  const created = listOf(result?.created)
    .map((row) => row?.id)
    .filter(Boolean);
  const existing = listOf(result?.existing).filter(Boolean);
  const stillListed = fresh ? existing.filter((id) => byId.has(id)) : existing;
  const filedElsewhere = (id) =>
    byId.has(id) && !evidenceRelevant(byId.get(id), program?.id, program?.parentProgramId);
  return {
    attach: [...new Set([...created, ...stillListed])],
    recorded: created.length,
    gone: existing.length - stillListed.length,
    missing: listOf(result?.missing).length,
    elsewhere: stillListed.filter(filedElsewhere).length,
  };
}

/** The application's attached ids with these added, each once, the earlier ones first. */
export function withAttached(application, ids) {
  return [...new Set([...(application?.evidenceIds || []), ...ids])];
}

/** "1 is … it" or "2 are … them", for the part about rows filed under another program. */
function elsewherePart(count) {
  const [verb, it] = count === 1 ? ['is', 'it'] : ['are', 'them'];
  return `${count} ${verb} filed under another program: add this program to ${it} on the Evidence tab to list ${it} with this program's items`;
}

/**
 * What an attach did, in words, for the message shown afterwards. A part
 * that is zero is left out, except the first.
 */
export function attachSummary({ attach, recorded, gone, missing, elsewhere }) {
  const parts = [`${attach.length} attached`];
  if (recorded) parts.push(`${recorded} recorded on the Evidence tab first`);
  if (elsewhere) parts.push(elsewherePart(elsewhere));
  if (missing) parts.push(`${missing} not found any more`);
  if (gone) parts.push(`${gone} not attached: recorded before, then removed from the Evidence tab`);
  return parts.join(' · ');
}

/**
 * Why an attached row is not listed under a requirement, in words.
 *
 *   gone       its row has been removed from the Evidence tab
 *   elsewhere  it is filed under another program only
 *   unlisted   it is filed here, and no requirement lists it: none takes its
 *              kind, or it names a requirement this program does not have,
 *              or the program has no requirements yet
 */
export const NOT_LISTED = Object.freeze({
  gone: 'no longer on the Evidence tab',
  elsewhere: 'filed under another program',
  unlisted: 'no requirement here lists it',
});

/** Whether the checklist lists this row under one of the program's requirements. */
function onChecklist(item, program) {
  return (
    evidenceRelevant(item, program?.id, program?.parentProgramId) &&
    listOf(program?.requirements).some((requirement) => evidenceCountsToward(item, requirement))
  );
}

/**
 * The attached rows the requirement checklist does not show, each with the
 * reason: `[{ id, item, reason }]`, in the order they were attached.
 *
 * The checklist lists a row under a requirement when the row is filed under
 * this program (or under no program) and that requirement lists it. A row
 * can be attached without being either (NOT_LISTED says how). Such a row is
 * still attached, and a tick on the checklist was the only way to detach
 * one. This is the list that puts the tick back ("Also attached",
 * AlsoAttached.jsx). An attached id with no row left on the Evidence tab is
 * here too (`item` is null), so it can be detached as well.
 */
export function notOnChecklist(application, program, evidence) {
  const byId = new Map(listOf(evidence).map((item) => [item.id, item]));
  return listOf(application?.evidenceIds)
    .map((id) => ({ id, item: byId.get(id) || null }))
    .filter(({ item }) => !item || !onChecklist(item, program))
    .map(({ id, item }) => ({ id, item, reason: notListedReason(item, program) }));
}

function notListedReason(item, program) {
  if (!item) return NOT_LISTED.gone;
  const here = evidenceRelevant(item, program?.id, program?.parentProgramId);
  return here ? NOT_LISTED.unlisted : NOT_LISTED.elsewhere;
}
