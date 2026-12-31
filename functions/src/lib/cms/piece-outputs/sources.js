/**
 * sources.js: the places that keep a link to a piece of content, by name.
 *
 * Each one is a record elsewhere in the admin that stores the piece's id (or,
 * for a newsletter, its web address). readers.js says how each is read. The
 * browser keeps a copy of this list with the words and links it shows
 * (frontend/src/components/admin/shared/piece-outputs/outputPlaces.js), and its test fails when the two differ,
 * so add a place here first.
 *
 *   social      a social post written for the piece
 *   newsletter  a newsletter issue that lists the piece
 *   lessons     an audio lesson made from the piece's text
 *   books       an audio book that names the piece as a source
 *   podcast     a podcast transcript written from the piece
 *   evidence    a contribution recorded from the piece
 *   pieces      another piece that names this one as something it covers
 *   recordings  a stored recording that was turned into this piece
 *   images      a picture generated for the piece
 *   older       an article record from before the pipeline, tied to the piece
 *
 * NOT HERE, because no link is stored on this site: a Link hub post (kept by
 * the outside service, matched by address only). The Second Brain's notes are
 * private to their owner and have their own panel in the Editor.
 *
 * Imports nothing, so the browser's test can read it.
 */
export const OUTPUT_SOURCE_IDS = Object.freeze([
  'social',
  'newsletter',
  'lessons',
  'books',
  'podcast',
  'evidence',
  'pieces',
  'recordings',
  'images',
  'older',
]);

/** What the checklist may ask for, in the order it is shown (checklist.js). */
export const CHECKLIST_IDS = Object.freeze([
  'summary',
  'cover',
  'topic',
  'address',
  'audio',
  'social',
  'newsletter',
]);

/** The most records listed for one place; one more is read, to know whether there are others. */
export const OUTPUT_ROWS_MAX = 25;
