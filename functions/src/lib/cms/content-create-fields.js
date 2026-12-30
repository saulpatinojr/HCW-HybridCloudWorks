/**
 * content-create-fields.js: the fields a new piece never takes from the
 * request, because the server sets them itself.
 *
 * ONE LIST FOR A SAVE AND A CREATE. A save refuses the fields in
 * FORBIDDEN_CONTENT_UPDATE_KEYS (content-update-validation.js). A create
 * leaves the same fields alone: it stores the piece without them and names
 * the ones it left out in its answer (`ignoredFields`), so a caller can see
 * what was not taken. The list a create leaves alone is worked out from the
 * save's list, so a name added there is left alone by a create by default,
 * with no second edit.
 *
 * The few fields of the save's list that a create deals with in its own way
 * are named in CREATE_HANDLES_ITSELF, each with its reason. Some of those
 * reasons name a step of the HTTP route (content-create.js `refuseCreate`
 * and the route's own filter), not of the write path: the address refusal,
 * the publisher check and the removal of `sourceRecordingId` happen in the
 * route, so a server-side caller of createContentDocument is trusted to send
 * its own values for those.
 *
 * content-create-fields.test.js holds the create's list to a written-out
 * copy, so a name added to the save's list fails that test until someone
 * has looked at what a create should do with it. It also fails when a name
 * in CREATE_HANDLES_ITSELF is no longer on the save's list.
 */
import {
  FORBIDDEN_CONTENT_UPDATE_KEYS,
  PIECE_ADDRESS_FIELDS,
} from "./content-update-validation.js";

const PUBLISHER_GATE =
  "a create may name the starting status; for a public or archived one the create route asks for the publisher role (createsPublicContent)";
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

/** Every field a create leaves alone: the save's list, less the ones above. */
export const CREATE_SERVER_FIELDS = Object.freeze(
  [...FORBIDDEN_CONTENT_UPDATE_KEYS].filter(
    (field) => !CREATE_HANDLES_ITSELF.has(field),
  ),
);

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
