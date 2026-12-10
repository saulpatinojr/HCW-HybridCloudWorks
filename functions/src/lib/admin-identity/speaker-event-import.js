/**
 * speaker-event-import.js: POST /api/importSpeakerEventsIcs, editor (#2162).
 *
 * The body is `{ ics: "<the text of a .ics file>" }`. Each event in the file
 * becomes one talk record in `speakerevents`, read by
 * ./speaker-event-ics.js:
 *
 *   - NEW: the record is created with status `idea` (PENDING on the
 *     Calendar), `display: false` (not on the public site until the owner
 *     ticks it), and `icsUid`, the event's UID, which links the record to
 *     the event it came from.
 *   - AGAIN: the record id is made from the UID (icsDocId), so importing the
 *     same event a second time finds the first record and updates the fields
 *     the file carries (name, dates, place, description, link). It never
 *     makes a second record, and it never changes the status, the public
 *     switch or anything else the owner set in the Speaking page.
 *
 * Every write is guarded: a create uses `createDoc` (refused if another
 * import has just made it) and an update names the version it read
 * (`ifMatch`), and either race is read again and tried again a few times.
 * Each record written is one audit row. Nothing here logs the file's text.
 */
import { json } from '../http/admin-handler.js';
import { errorResponse } from '../http/error-response.js';
import { recordMutationAudit } from '../audit.js';
import { isLostWriteRace } from '../cosmos-precondition.js';
import { validateSpeakerEventData } from './speaker-event-rules.js';
import { parseSpeakerEventsIcs } from './speaker-event-ics.js';
import { isGone } from './speaker-event-versions.js';

/** How many times one event is read and written again when another save got there first. */
export const IMPORT_WRITE_ATTEMPTS = 3;

/** The status a new imported talk starts with: an idea, PENDING on the Calendar. */
export const IMPORTED_STATUS = 'idea';

/** The name a new talk gets when its event has no title (SUMMARY). A re-import never writes it. */
export const UNTITLED_EVENT = 'Untitled event';

/** One write: create the record, or update the file's fields on the one stored. */
async function tryImportWrite(store, { docId, fields, stamps, created }) {
  const existing = await store.readDoc('speakerevents', docId, docId);
  try {
    if (!existing) {
      const doc = {
        id: docId,
        eventName: UNTITLED_EVENT,
        ...fields,
        status: IMPORTED_STATUS,
        display: false,
        ...stamps,
        ...created,
      };
      await store.createDoc('speakerevents', doc);
      return { existing: null, written: doc, outcome: 'created' };
    }
    await store.patchDoc('speakerevents', docId, { ...fields, ...stamps }, { ifMatch: existing._etag });
    return { existing, written: fields, outcome: 'updated' };
  } catch (error) {
    if (isLostWriteRace(error) || isGone(error)) return null;
    throw error;
  }
}

async function importOne(store, spec) {
  for (let attempt = 0; attempt < IMPORT_WRITE_ATTEMPTS; attempt += 1) {
    const result = await tryImportWrite(store, spec);
    if (result) return result;
  }
  return { existing: null, written: null, outcome: 'conflict' };
}

/** The fields an event writes, checked by the talk form's own rules, with the UID and last day added. */
function fieldsFor(event) {
  const { endDate, ...formFields } = event.data;
  const checked = validateSpeakerEventData(formFields);
  if (checked.error) return { error: 'An event in the file has a field the talk form refuses, so it was skipped.' };
  const fields = { ...checked.value, icsUid: event.uid };
  if (endDate) fields.endDate = endDate;
  return { fields };
}

async function importEvent(ctx, event, { user, context, stamps, created }) {
  const checked = fieldsFor(event);
  if (checked.error) return { problem: checked.error };
  const write = await importOne(ctx.store, { docId: event.docId, fields: checked.fields, stamps, created });
  if (write.outcome === 'conflict') {
    return { problem: 'An event kept changing while it was imported. Import the file again.' };
  }
  await recordMutationAudit(ctx.store, {
    action: 'speaker_event_imported',
    actor: user,
    resource: `speakerevents:${event.docId}`,
    before: write.existing,
    after: { id: event.docId, ...write.written, ...stamps },
    details: { docId: event.docId, outcome: write.outcome, source: 'ics' },
    now: ctx.now,
    uuid: ctx.uuid,
    context,
  });
  return {
    row: {
      docId: event.docId,
      outcome: write.outcome,
      eventName: write.written.eventName ?? write.existing?.eventName ?? null,
      date: checked.fields.date ?? null,
      startsAt: event.startsAt,
      timeZone: event.timeZone,
    },
  };
}

/** POST /api/importSpeakerEventsIcs */
async function importSpeakerEventsIcs(ctx, request, context) {
  const auth = await ctx.guard.requireRole(request, 'editor');
  if (auth.error) return auth.error;
  try {
    const body = (await request.json().catch(() => null)) || {};
    const parsed = parseSpeakerEventsIcs(body.ics);
    if (parsed.error) return json(400, { error: parsed.error });

    const nowIso = ctx.now().toISOString();
    const by = ctx.actor(auth.user);
    const shared = {
      user: auth.user,
      context,
      stamps: { updatedAt: nowIso, updatedBy: by },
      created: { createdAt: nowIso, createdBy: by },
    };
    const rows = [];
    const problems = [...parsed.problems];
    // One at a time: the file is small (ICS_MAX_EVENTS), and each write is guarded.
    for (const event of parsed.events) {
      const result = await importEvent(ctx, event, shared);
      if (result.row) rows.push(result.row);
      else problems.push(result.problem);
    }
    const count = (outcome) => rows.filter((row) => row.outcome === outcome).length;
    return json(200, {
      success: true,
      created: count('created'),
      updated: count('updated'),
      skipped: problems.length,
      events: rows,
      problems,
    });
  } catch (error) {
    return errorResponse(context, 'Failed to import the calendar file', error, 500, request);
  }
}

/** @param {{ guard: object, store: object, now: () => Date, actor: (user: object) => string }} ctx */
export function createSpeakerEventImportHandlers(ctx) {
  return {
    importSpeakerEventsIcs: (request, context) => importSpeakerEventsIcs(ctx, request, context),
  };
}
