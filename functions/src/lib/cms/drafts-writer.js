/**
 * drafts-writer.js — what POST cms/drafts/{id}/writer may do to a draft.
 *
 *   { etag, action: "request", request }  store what the writer should do; the
 *                                         page then queues `write-draft`
 *   { etag, action: "accept" }            the suggestion becomes the draft, and
 *                                         the text it replaces is kept
 *   { etag, action: "dismiss" }           drop the suggestion
 *   { etag, action: "restore" }           swap the kept text back in
 *
 * Pure: it answers the patch to write or the reason not to. The route
 * (drafts-handlers.js) reads the draft, checks the version and writes. Only a
 * signed-in person reaches it: it is on no agent key's list of routes.
 */
import { ownerEnabled } from "../brain/model.js";
import { cleanWriterRequest, isWriterBusy } from "../content/draft-writer/model.js";
import { notesEnabled } from "../content/draft-writer/notes.js";
import { buildDraftUpdate, saveRefusal, toDraftView } from "./drafts.js";

const refuse = (status, code, error) => ({ refusal: { status, code, error } });

/** The fields a version of the article is made of. */
const versionOf = ({ title, subtitle, tags, body }) => ({ title, subtitle, tags, body });

/** Why these notes may not be used by this person, or null. */
function notesRefusal(request, { user, env }) {
  if (!request.noteIds?.length) return null;
  // The job has no signed-in person, so whose notes these are is settled here.
  if (!ownerEnabled(user, env)) return refuse(403, "NOTES_FORBIDDEN", "Second Brain notes belong to the site owner's account.");
  if (!notesEnabled(env)) return refuse(409, "NOTES_OFF", "Second Brain notes are switched off for AI. Untick the notes and try again.");
  return null;
}

function requestWork({ record, body, ...who }) {
  const request = cleanWriterRequest(body.request);
  const denied = notesRefusal(request, who);
  if (denied) return denied;
  const words = request.mode === "references" ? {} : { answers: request.answers, noteIds: request.noteIds };
  return {
    patch: { draftWriter: { ...record, ...words, version: 1, request, status: "requested", jobId: null, error: null, finishedAt: null } },
    details: { mode: request.mode, answers: Object.keys(request.answers || {}).length, notes: request.noteIds?.length || 0 },
  };
}

/** Put `version` into the draft and keep what it replaces. */
function swapIn({ current, record, version, editor, now }) {
  const { fields } = toDraftView(current);
  const next = {
    ...fields,
    title: version.title || fields.title,
    subtitle: version.subtitle || fields.subtitle,
    tags: version.tags?.length ? version.tags : fields.tags,
    body: version.body,
  };
  return {
    patch: {
      ...buildDraftUpdate(next, { current, editor, now }),
      draftWriter: { ...record, suggestion: null, previous: { ...versionOf(fields), savedAt: now().toISOString() } },
    },
    details: {},
  };
}

const ACTIONS = Object.freeze({
  request: requestWork,
  accept: (args) =>
    args.record.suggestion
      ? swapIn({ ...args, version: args.record.suggestion })
      : refuse(409, "NO_SUGGESTION", "There is no suggestion to use any more. Reload the draft."),
  dismiss: ({ record }) => ({ patch: { draftWriter: { ...record, suggestion: null } }, details: {} }),
  restore: (args) =>
    args.record.previous
      ? swapIn({ ...args, version: args.record.previous })
      : refuse(409, "NO_PREVIOUS", "There is no earlier version to go back to."),
});

/**
 * @param {{ current: object, body: object, user: object, editor: string,
 *   env?: object, now: () => Date }} args
 * @returns {{ refusal: object } | { patch: object, details: object }}
 */
export function planWriterAction({ current, body, user, editor, env = process.env, now }) {
  if (!Object.hasOwn(ACTIONS, String(body.action))) {
    return refuse(400, "BAD_ACTION", `action must be one of ${Object.keys(ACTIONS).join(", ")}.`);
  }
  const refused = saveRefusal(current);
  if (refused) return { refusal: refused };
  const record = current.draftWriter || {};
  if (isWriterBusy(record, now().getTime())) {
    return refuse(409, "WRITER_BUSY", "The writer is working on this draft. Wait for it to finish.");
  }
  return ACTIONS[body.action]({ current, record, body, user, editor, env, now });
}
