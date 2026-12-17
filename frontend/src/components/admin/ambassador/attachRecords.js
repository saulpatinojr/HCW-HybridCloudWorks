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
  IMPORT_IDS_MAX,
  IMPORT_SOURCES,
  evidenceCountsToward,
  readinessUnit,
  evidenceForApplication,
  evidenceRelevant,
  isUnfiled,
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
 * The most rows one application keeps attached. The server refuses a save
 * with more (functions/src/lib/ambassador/validate.js, the `evidenceIds`
 * rule; until #1983 it dropped the rest without saying so), and the page
 * refuses before such a save, so an item is never shown as attached and
 * then lost.
 */
export const ATTACHED_MAX = 500;

/**
 * What every record says in the picker once the application has no room.
 * Worded to read after a count as well ("3 cannot be attached (list is full)").
 */
export const ATTACHED_FULL = 'cannot be attached (list is full)';

const listOf = (value) => (Array.isArray(value) ? value : []);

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
 *   full         the application has ATTACHED_MAX rows attached: nothing more can be
 *   fullAfter    the same, found only after the items were recorded (step 2 is not sent)
 *   changed      a save of the attached list was refused: the application was saved
 *                in another tab or window since this page read it (#1983)
 */
export const ATTACH_WORDS = Object.freeze({
  finished: 'Attach finished',
  notRecorded: 'Could not attach',
  notAttached: 'Recorded, but not attached yet',
  attachAgain: 'The items are on the Evidence tab. Press Attach again to attach them.',
  saving:
    'The application is being saved, so the items were not attached. They are on the Evidence tab. Press Attach again in a moment.',
  full: `This application already has ${ATTACHED_MAX} items attached, the most it can have. Detach one first.`,
  fullAfter: `The items are on the Evidence tab, but this application's attached list is full (${ATTACHED_MAX}). Detach one, then press Attach again.`,
  changed:
    'This application was changed in another tab or window, so nothing was saved here. The page now shows what is stored: tick or attach again.',
});

/**
 * Whether a save was refused because the page's copy of the application is
 * older than the stored one: the server's 409 with code CONFLICT.
 */
export const isStaleCopy = (err) => err?.status === 409 && err?.code === 'CONFLICT';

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

/**
 * The application's attached ids as the server keeps them: text, trimmed,
 * no blanks, each once (validate.js cleanEvidenceIds counts after the same
 * cleaning). An older application that holds a repeat or a blank is then
 * never taken as fuller than the server would count it.
 */
export const attachedIds = (application) => [
  ...new Set(
    listOf(application?.evidenceIds)
      .map((id) => (typeof id === 'string' ? id.trim() : ''))
      .filter(Boolean)
  ),
];

/** How many more rows this application can have attached. */
export const attachRoom = (application) =>
  Math.max(0, ATTACHED_MAX - attachedIds(application).length);

const moreItems = (count) => `${count} more ${count === 1 ? 'item' : 'items'}`;

/**
 * Why this many records cannot be attached with this much room, in words,
 * or '' when they can. Asked before the import, so nothing is recorded on
 * the Evidence tab for a record that could not then be attached.
 */
export function roomRefusal(room, chosen) {
  if (chosen <= room) return '';
  if (room === 0) return ATTACH_WORDS.full;
  return `This application has room for ${moreItems(room)}, and ${chosen} were chosen. It can have ${ATTACHED_MAX} attached: choose fewer, or detach some first.`;
}

/**
 * The dialog's one line about room. It is shown only when the room left,
 * and not the most one import takes, is what stops the choosing; '' otherwise.
 */
export function roomNote(room) {
  if (room >= IMPORT_IDS_MAX) return '';
  if (room === 0) return ATTACH_WORDS.full;
  return `This application has room for ${moreItems(room)}: it can have ${ATTACHED_MAX} attached.`;
}

const fullReason = () => ATTACHED_FULL;
const NO_ROOM = Object.freeze({ blockedReason: fullReason });

/**
 * What the dialog's list is told for an application with this much room:
 * the most that may be ticked (the room, or the most one import takes,
 * whichever is less), or, with no room, that no record can be chosen.
 */
export function roomRule(room) {
  return room === 0 ? NO_ROOM : { maxSelected: Math.min(IMPORT_IDS_MAX, room) };
}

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
  return [...new Set([...attachedIds(application), ...ids])];
}

/**
 * Whether attaching these rows would pass ATTACHED_MAX. The last check
 * before the save. The dialog and roomRefusal stop this earlier; it is here
 * so that a list the server would cut is never sent, whatever came before.
 */
export const overRoom = (application, ids) => withAttached(application, ids).length > ATTACHED_MAX;

/**
 * The attached ids after a tick on the checklist: without the row when it
 * was attached, with it when it was not. Null when adding it would pass
 * ATTACHED_MAX; unticking is always allowed.
 */
export function withToggled(application, id) {
  const current = attachedIds(application);
  if (current.includes(id)) return current.filter((attached) => attached !== id);
  return current.length < ATTACHED_MAX ? [...current, id] : null;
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
 *   unfiled    it was entered by hand and names no requirement, so it counts
 *              toward none until it is filed (Evidence tab, Edit)
 */
export const NOT_LISTED = Object.freeze({
  gone: 'no longer on the Evidence tab',
  elsewhere: 'filed under another program',
  unlisted: 'no requirement here lists it',
  unfiled: 'entered by hand and not filed under a requirement',
});

/** Whether the checklist lists this row under one of the program's requirements. */
function onChecklist(item, program) {
  return (
    evidenceRelevant(item, program?.id, program?.parentProgramId) &&
    listOf(program?.requirements).some((requirement) =>
      evidenceCountsToward(item, requirement, readinessUnit(program))
    )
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
  if (!evidenceRelevant(item, program?.id, program?.parentProgramId)) return NOT_LISTED.elsewhere;
  return isUnfiled(item, readinessUnit(program)) ? NOT_LISTED.unfiled : NOT_LISTED.unlisted;
}
