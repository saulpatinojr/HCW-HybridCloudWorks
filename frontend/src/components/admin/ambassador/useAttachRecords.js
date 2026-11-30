/**
 * "Attach from Pages", run (#1951): the two steps attachRecords.js describes,
 * one after the other, with a message for each way it can end.
 *
 *   step 1 refused            nothing was recorded or attached. The write
 *                             says "Could not attach" with the server's reason.
 *   nothing to attach         every record chosen was not found or had been
 *                             removed. The summary says so; no save is made.
 *   the application is being  step 2 would be quietly ignored, so it is not
 *   saved by something else   sent: the message says the items are on the
 *                             Evidence tab and to press Attach again.
 *   step 2 refused            the same thing to do, said by the write, with
 *                             the server's reason.
 *   done                      "Attach finished", with the summary.
 *
 * In every case that is not "done" the dialog stays open with its ticks, and
 * pressing Attach again is safe: a record already recorded is answered as it
 * is by the import, never recorded again.
 *
 * The hook answers what the checklist's button needs: whether an attach is
 * under way, the technology its picker's filter starts on (the program's
 * `provider`, used only when a source names exactly that technology), and
 * the function that attaches.
 */
import {
  ATTACH_SOURCES,
  ATTACH_WORDS,
  attachSummary,
  evidenceToAttach,
  withAttached,
} from './attachRecords';

/** Step two: one save of the attached ids. True when it is saved, or there was nothing to save. */
async function saveAttached({ application, hub, toast }, ids) {
  if (ids.length === 0) return true;
  // Asked as it stands now, not as the page was last drawn: a save of this
  // application may have started while step 1 was out.
  if (hub.isBusy?.(application.id)) {
    toast({
      title: ATTACH_WORDS.notAttached,
      description: ATTACH_WORDS.saving,
      variant: 'destructive',
    });
    return false;
  }
  return Boolean(await hub.writes.attachEvidence(application.id, withAttached(application, ids)));
}

/** Both steps. True when the records chosen are attached (or there was nothing left to attach). */
async function attachRecords(context, source, ids) {
  const { program, hub, toast } = context;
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
 * @returns {{ busy: boolean, technology: string, onAttach: (source: string, ids: string[]) => Promise<boolean> }}
 */
export default function useAttachRecords(context) {
  const { application, program, hub } = context;
  const importing = ATTACH_SOURCES.some((source) => hub.busyIds.has(`import:${source}`));
  return {
    busy: importing || hub.busyIds.has(application.id),
    technology: program?.provider || '',
    onAttach: (source, ids) => attachRecords(context, source, ids),
  };
}
