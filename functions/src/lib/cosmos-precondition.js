/**
 * One answer to "did the database refuse this guarded write?" (#2051).
 *
 * A guarded write only goes through if the record has not changed since it
 * was read. The write carries the record's ETag (the version stamp the
 * database puts on every record), and when the stored stamp is no longer the
 * same the database answers HTTP 412, "precondition failed". That is a lost
 * race with another write, not a fault: the caller reads the record again,
 * or tells the person their copy is out of date.
 *
 * WHY THIS EXISTS. Each area of lib/ had its own private test for that
 * answer, and they had drifted apart: some read `code`, some `code` or
 * `statusCode`, one `status` as well, one the error's message text. All of
 * them worked, because the real client (cosmos-client.js) and the database's
 * own library both put the number in `code`. This is the one test, so the
 * next area does not write an eleventh.
 *
 * WHAT IT READS. The number 412 in `code` (the database library, and the
 * errors cosmos-client.js makes itself) or in `statusCode` (the name the
 * other Azure libraries use for the same number). Nothing else: not the
 * message text, which is written for people and can change, and not a 404
 * ("the record is gone") or a 409 ("a record with that id already exists"),
 * which are different answers. A caller that treats one of those the same way
 * says so beside its own call, except for the 409 on its own and the common
 * "412 or 409" pair, which have their own names below (isAlreadyExists and
 * isLostWriteRace).
 *
 * This file imports nothing, on purpose, like cosmos-call-shape.js: any file
 * can use it without loading the database library.
 */

/**
 * HTTP 412, "precondition failed": the record changed since it was read.
 * Not exported, on purpose: a file that compared with this name would be a
 * private check the call-sites test cannot see. Ask isPreconditionFailed.
 */
const PRECONDITION_FAILED = 412;

/**
 * HTTP 409, "conflict": a create found a record with that id already there.
 * Private for the same reason as the 412 above.
 */
const CONFLICT = 409;

/** True when `error` carries `status` in `code` or in `statusCode`. */
const hasStatus = (error, status) => error?.code === status || error?.statusCode === status;

/**
 * True when `error` is the database refusing a guarded write because the
 * record changed since it was read (HTTP 412).
 *
 * @param {unknown} error what the write threw
 * @returns {boolean}
 */
export function isPreconditionFailed(error) {
  return hasStatus(error, PRECONDITION_FAILED);
}

/**
 * The same 412, read only where the database puts it (`code`). For a catch
 * that also covers a call to file storage: storage carries its own 412 (a
 * missing lease, a failed condition) in `statusCode`, with a word in `code`,
 * and that is a storage fault, not a record that changed. Database callers
 * whose catch covers nothing else ask isPreconditionFailed.
 *
 * @param {unknown} error what the write threw
 * @returns {boolean}
 */
export function isDatabasePreconditionFailed(error) {
  return error?.code === PRECONDITION_FAILED;
}

/**
 * True when `error` is the database refusing a create because a record with
 * that id is already there (HTTP 409). A create cannot be refused with 412,
 * so a caller that only creates asks this and stays exactly as narrow as it
 * was.
 *
 * @param {unknown} error what the write threw
 * @returns {boolean}
 */
export function isAlreadyExists(error) {
  return hasStatus(error, CONFLICT);
}

/**
 * True when `error` means another write got there first: the record changed
 * since it was read (412), or a record was created since a read that found
 * none (409). Many read-change-write loops treat the two alike: read again
 * and decide again. A caller that must tell them apart asks
 * isPreconditionFailed instead.
 *
 * @param {unknown} error what the write threw
 * @returns {boolean}
 */
export function isLostWriteRace(error) {
  return isPreconditionFailed(error) || isAlreadyExists(error);
}
