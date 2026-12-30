/**
 * content-create-fields.js: the fields a new piece never takes from the
 * request, because the server sets them itself.
 *
 * ONE LIST FOR A SAVE AND A CREATE. A save refuses the fields in
 * FORBIDDEN_CONTENT_UPDATE_KEYS (content-update-validation.js). A create
 * leaves the same fields alone: it stores the piece without them and names
 * the ones it left out in its answer (`ignoredFields`), so a caller can see
 * what was not taken. The list a create leaves alone is worked out from the
 * save's list, so a field added there is left alone here with no second edit.
 *
 * The few fields of the save's list that a create deals with in its own way
 * are named in CREATE_HANDLES_ITSELF, each with its reason.
 * content-create-fields.test.js fails when a field of the save's list is in
 * neither place, and when a name here is no longer on the save's list.
 */
import {
  FORBIDDEN_CONTENT_UPDATE_KEYS,
  PIECE_ADDRESS_FIELDS,
} from "./content-update-validation.js";

const PUBLISHER_GATE =
  "a create may name the starting status; a public or archived one asks for the publisher role (createsPublicContent)";
const SOURCE_DATE =
  "the source's own published date, which the duplicate check reads";
const OVERWRITTEN = "overwritten with the server's own value on every create";
const ADDRESS_REFUSED =
  "the create route refuses it by name, as a save does (addressFieldNamedIn)";
const INTERVIEW_ROUTE =
  "dropped unless the interview route creates the piece (interviewAllowed)";

/**
 * The fields a save refuses that a create deals with itself, and how. A Map,
 * so a field named like an Object prototype member cannot read as listed.
 */
export const CREATE_HANDLES_ITSELF = new Map([
  ["contentStatus", PUBLISHER_GATE],
  ["Status", PUBLISHER_GATE],
  ["Live", PUBLISHER_GATE],
  ["publishedAt", SOURCE_DATE],
  ["Published At", SOURCE_DATE],
  ["createdBy", OVERWRITTEN],
  ["updatedAt", OVERWRITTEN],
  ["type", "normalised to a type the site publishes"],
  [
    "originRef",
    "checked against the record it names by the route, and passed in apart from the data",
  ],
  [
    "sourceRecordingId",
    "set by the recording drafter, which calls the write path itself; the create route removes it first",
  ],
  ...PIECE_ADDRESS_FIELDS.map((field) => [field, ADDRESS_REFUSED]),
  ...["consent", "provenance", "interview", "transcription"].map((field) => [
    field,
    INTERVIEW_ROUTE,
  ]),
]);

/**
 * Fields the server sets itself that are not on the save's list: the stamps
 * the reject, archive and delete steps write (content-status.js,
 * content-status-transition.js, content-workflow.js, timers/content-cleanup.js).
 * A new piece has been through none of those steps.
 */
export const CREATE_ALSO_LEAVES_ALONE = Object.freeze([
  "rejectedAt",
  "archivedAt",
  "deletionRequestedBy",
  "deletionReason",
  "softDeletedReason",
]);

/** Every field a create leaves alone, once each. */
export const CREATE_SERVER_FIELDS = Object.freeze([
  ...new Set([
    ...[...FORBIDDEN_CONTENT_UPDATE_KEYS].filter(
      (field) => !CREATE_HANDLES_ITSELF.has(field),
    ),
    ...CREATE_ALSO_LEAVES_ALONE,
  ]),
]);

/**
 * `approvedForNews` is a retired flag that the server only ever writes as
 * false, and the server's own drafters send it so (content/draft-from-recording.js).
 * Sent as false it is kept, since that is the server's value; any other
 * value is left out like the rest of the list.
 */
const isServersOwnValue = (field, value) =>
  field === "approvedForNews" && value === false;

/** The left-alone fields the data names, apart from one sent with the server's own value. */
const namedServerFields = (data) =>
  CREATE_SERVER_FIELDS.filter(
    (field) =>
      Object.hasOwn(data, field) && !isServersOwnValue(field, data[field]),
  );

/**
 * The data without the fields a create leaves alone. A copy; the data given
 * is not changed.
 *
 * @param {object} [data]
 * @returns {object}
 */
export function withoutServerFields(data = {}) {
  const kept = { ...data };
  for (const field of namedServerFields(data)) delete kept[field];
  return kept;
}

/**
 * The left-alone fields the data named with a value, for the answer's
 * `ignoredFields`. One sent as null is dropped without a note: a copied
 * document often carries them so.
 *
 * @param {object} [data]
 * @returns {string[]}
 */
export function serverFieldsSentIn(data = {}) {
  return namedServerFields(data).filter((field) => data[field] != null);
}
