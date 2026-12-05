/**
 * "Attach from Pages", run (#1951): the two steps attachRecords.js describes,
 * one after the other, with a message for each way it can end.
 *
 *   no room                   the application cannot have that many more rows
 *                             attached (ATTACHED_MAX). Nothing is sent: the
 *                             message says how much room there is.
 *   step 1 refused            nothing was recorded or attached. The write
 *                             says "Could not attach" with the server's reason.
 *   nothing to attach         every record chosen was not found or had been
 *                             removed. The summary says so; no save is made.
 *   the application is being  step 2 would be quietly ignored, so it is not
 *   saved by something else   sent: the message says the items are on the
 *                             Evidence tab and to press Attach again.
 *   no room after all         the rows to attach would pass ATTACHED_MAX.
 *                             Step 2 is not sent: the message says the items
 *                             are on the Evidence tab and to detach one first.
 *   step 2 refused            the same thing to do as for a save under way,
 *                             said by the write, with the server's reason.
 *   done                      "Attach finished", with the summary.
 *
 * In every case that is not "done" the dialog stays open with its ticks, and
 * pressing Attach again is safe: a record already recorded is answered as it
 * is by the import, never recorded again.
 *
 * The hook answers what the checklist's button needs: whether an attach is
 * under way, the technologies its picker's filter may start on (the
 * program's own, in order; programTechnology.js says which, and the picker
 * starts on the first one the chosen source names), and the function that
 * attaches. The Links list's "Pick a link" is given the same technologies.
 */
import {
  ATTACH_SOURCES,
  ATTACH_WORDS,
  attachRoom,
  attachSummary,
  evidenceToAttach,
  overRoom,
  roomRefusal,
  withAttached,
} from './attachRecords';
import { pickerTechnologies } from './programTechnology';

/** Why step two cannot be sent, in words, or '' when it can. */
function saveRefusal({ application, hub }, ids) {
  // Asked as it stands now, not as the page was last drawn: a save of this
  // application may have started while step 1 was out.
  if (hub.isBusy?.(application.id)) return ATTACH_WORDS.saving;
  return overRoom(application, ids) ? ATTACH_WORDS.fullAfter : '';
}

/** Step two: one save of the attached ids. True when it is saved, or there was nothing to save. */
async function saveAttached(context, ids) {
  const { application, hub, toast } = context;
  if (ids.length === 0) return true;
  const refusal = saveRefusal(context, ids);
  if (refusal) {
    toast({ title: ATTACH_WORDS.notAttached, description: refusal, variant: 'destructive' });
    return false;
  }
  // The version read goes with the save, so one made from an older copy is refused (#1983).
  const etag = application._etag || null;
  return Boolean(
    await hub.writes.attachEvidence(application.id, withAttached(application, ids), etag)
  );
}

/** Both steps. True when the records chosen are attached (or there was nothing left to attach). */
async function attachRecords(context, source, ids) {
  const { application, program, hub, toast } = context;
  // Room is asked first, so nothing is recorded that could not then be attached.
  const noRoom = roomRefusal(attachRoom(application), ids.length);
  if (noRoom) {
    toast({ title: ATTACH_WORDS.notRecorded, description: noRoom, variant: 'destructive' });
    return false;
  }
  // A new row is recorded under this application's program, the narrowest choice.
  const result = await hub.writes.recordForAttach(source, ids, [program.id]);
  if (!result) return false;
  const found = evidenceToAttach(result, program);
  const done = await saveAttached(context, found.attach);
  if (done) toast({ title: ATTACH_WORDS.finished, description: attachSummary(found) });
  return done;
}

/**
 * @param {object} context
 * @param {object} context.application the application being filled in
 * @param {object|null} context.program its program
 * @param {object} context.hub the page's data and writes (useAmbassadorData.js)
 * @param {Function} context.toast
 * @returns {{ busy: boolean, technology: string[], onAttach: (source: string, ids: string[]) => Promise<boolean> }}
 */
export default function useAttachRecords(context) {
  const { application, program, hub } = context;
  const importing = ATTACH_SOURCES.some((source) => hub.busyIds.has(`import:${source}`));
  return {
    busy: importing || hub.busyIds.has(application.id),
    technology: pickerTechnologies(program),
    onAttach: (source, ids) => attachRecords(context, source, ids),
  };
}
