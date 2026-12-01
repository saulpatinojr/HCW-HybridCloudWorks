/**
 * recording-picks.js — a stored recording as another Page's form may pick
 * it (#1984). Pure: no store and no request.
 *
 * A stored recording (the Recording Hub's `recordings` container) holds a
 * title, the moment it was stored and a transcript. It holds no address for
 * its audio: the upload job deletes the audio once it is transcribed, on
 * purpose (podcast/recording-upload.js). So what a form can take from a
 * recording is its transcript, and a recording without one has nothing to
 * offer.
 *
 * Two reads use this file, and it is what keeps them in step:
 *
 *   - the shared record picker lists the recordings that have a transcript
 *     (record-sources/readers.js), as a title and a day and nothing else;
 *   - the Recording Hub's own route answers the one recording picked, with
 *     its transcript (`GET cms/recordings/{id}`, ./recordings.js).
 *
 * The list never carries a transcript, or any part of one. A transcript is
 * somebody's own words, and it can be long: where it is saved nothing limits
 * its length but the database's limit on one stored record. So the record
 * picker hands over none, and a form that needs one reads the one recording
 * picked, by id. This file is about those two reads only: other Pages' own
 * routes that read recordings are not its business (#2010).
 *
 * Both reads take a recording whatever its `status` says, `archived`
 * included. That is on purpose: the Recording Hub's own list shows every
 * stored recording, and a picker that hid some would disagree with it.
 */
import { toCalendarDate } from '../ambassador/model.js';

/**
 * The query the picker lists recordings with: at most 500, in no promised
 * order (record-sources/list.js sorts what comes back and says what that
 * limit means), and only the three small fields a row is made from.
 *
 * "Has a transcript" is tested in the database, by the WHERE clause, so no
 * transcript is sent to this server to be measured: a stored recording has
 * no flag and no length field that says so. The database itself still opens
 * each recording to apply the test, because `LENGTH` and `TRIM` cannot be
 * answered from its index, so the cost of this query grows with the number
 * and the size of the stored recordings. If that cost ever matters, the fix
 * is to store a small "has a transcript" field when a recording is saved and
 * to test that instead.
 *
 * `hasTranscript` below is the same test in JavaScript, for a whole record.
 */
export const PICKABLE_RECORDINGS_QUERY =
  'SELECT TOP 500 c.id, c.title, c.createdAt FROM c ' +
  'WHERE IS_STRING(c.transcript) AND LENGTH(TRIM(c.transcript)) > 0';

/** Whether a stored recording has a transcript: text with something in it besides spaces. */
export function hasTranscript(doc) {
  return typeof doc?.transcript === 'string' && doc.transcript.trim() !== '';
}

/**
 * The most characters of a recording's title a row or the one-recording
 * answer carries. Where a recording is saved nothing limits its title, so
 * it is cut here; what is stored is not changed.
 */
export const RECORDING_TITLE_MAX_CHARS = 300;

/**
 * The longest id the database can hold, in UTF-8 bytes, not characters:
 * "Maximum length of ID value: 1,023 bytes", Per-item limits,
 * https://learn.microsoft.com/azure/cosmos-db/concepts-limits#per-item-limits
 * (the limit lib/podcast/host-record.js holds a transcript's id to).
 */
export const RECORDING_ID_MAX_BYTES = 1023;

/** The four characters the same page says an id may not contain. */
const NOT_IN_AN_ID = /[/\\?#]/;

/**
 * Whether an id is one the database could hold: not empty, at most
 * RECORDING_ID_MAX_BYTES bytes long, and with none of the four characters
 * the database does not allow in an id. An id that fails names no
 * recording, so a read answers "not found" for it without asking the
 * database, where it would otherwise fail as a server error. An id the
 * database can hold is never turned away here, however long.
 */
export function isReadableRecordingId(id) {
  if (typeof id !== 'string' || id.length === 0) return false;
  return Buffer.byteLength(id, 'utf8') <= RECORDING_ID_MAX_BYTES && !NOT_IN_AN_ID.test(id);
}

/**
 * What a picker row and the one-recording answer both say about a stored
 * recording: its id, its title and the day it was stored (`createdAt`, the
 * date the Recording Hub shows for it), as `YYYY-MM-DD` or null.
 *
 * A recording with no title gets "Recording " and its id, the way every
 * record source names a record that has no name of its own. The title is
 * cut to RECORDING_TITLE_MAX_CHARS, with no mark added and no space left at
 * the cut.
 */
export function recordingSummary(doc) {
  const stored = typeof doc.title === 'string' ? doc.title.trim() : '';
  const title = stored || `Recording ${doc.id}`;
  return {
    id: doc.id,
    title: title.slice(0, RECORDING_TITLE_MAX_CHARS).trimEnd(),
    date: toCalendarDate(doc.createdAt),
  };
}
