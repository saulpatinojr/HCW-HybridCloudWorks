/**
 * sources.js — the list of record sources (#1951).
 *
 * A record source is one kind of record that an admin Page already holds and
 * that any other Page may offer as a pull-down or a search: the talks on the
 * Speaking Page, the certifications on the Certifications Page, the pieces
 * visitors can open on Live Pages. A Page that offers one keeps a reference
 * (which source, which id) and reads the record when it needs it. Nothing is
 * stored twice, and no new store is added.
 *
 * This is the ONE list. Everything else reads it:
 *
 *   - readers.js says how each source is read from the database;
 *   - list.js searches and filters a source;
 *   - handlers.js answers `GET cms/records/{source}` and asks for `minRole`;
 *   - agent-content/admin-access.js opens that route to an agent key (an API
 *     key an outside agent uses) only for the sources whose `agentSection`
 *     switch is on for that key;
 *   - the browser's copy, frontend/src/lib/recordSources.js, is held to this
 *     file by frontend/src/lib/recordSources.test.js.
 *
 * This file imports nothing, on purpose: the browser's test reads it, and
 * the frontend's own CI job does not install the database client.
 *
 * ADDING A SOURCE touches three places: an entry here; its reader in
 * readers.js (OWN_READERS); and the same entry in the browser's copy,
 * frontend/src/lib/recordSources.js. It does not need an entry in the
 * evidence import's readers, and gets one there only if that kind of record
 * should also be importable as evidence. The checklist is in
 * .claude/CLAUDE.md, "How the admin Pages connect".
 *
 * Each entry:
 *
 *   id            the name in the route and in a stored reference
 *   page          the nav id (frontend/src/config/adminNav.js) of the Page
 *                 that owns the records
 *   label         what the picker calls the records, three words at most
 *   minRole       the lowest role that may list them, the same role the
 *                 owning Page asks for
 *   agentSection  the switch on an agent key that lets it read the owning
 *                 Page (agent-content/keys.js CAPABILITIES)
 *   fields        the extra fields a row of this source can carry, by name;
 *                 empty for a source that has none
 *
 * EXTRA FIELDS (#1984). Every row has the same few fields (readers.js). A
 * form that needs one more thing about a record asks for it by name:
 * `GET cms/records/content?fields=summary`. A row then also carries that
 * field, always as text ('' when the record has none). A caller that does
 * not ask gets exactly the rows it always got. A name the source does not
 * list is passed over, not refused (list.js says why). An extra field
 * belongs to the same record on the same Page, so the same role and the
 * same agent key switch guard it: nothing here opens another Page.
 *
 *   content         `summary`: the piece's summary as plain text, 280
 *                   characters at most, read the way a newsletter block
 *                   reads it
 *   certifications  `examCode`: the exam's code ("EX-100"), 40 characters
 *                   at most
 *
 * readers.js says how each is read, and readers.test.js fails when the
 * names here and the readers there differ.
 */
export const RECORD_SOURCES = Object.freeze([
  Object.freeze({
    id: 'speaking',
    page: 'speaking',
    label: 'Talks',
    minRole: 'editor',
    agentSection: 'admin.spotlight',
    fields: Object.freeze([]),
  }),
  Object.freeze({
    id: 'certifications',
    page: 'certifications',
    label: 'Certifications',
    minRole: 'editor',
    agentSection: 'admin.spotlight',
    fields: Object.freeze(['examCode']),
  }),
  // Only what visitors can open: readers.js holds every row to the public
  // site's own rule.
  Object.freeze({
    id: 'content',
    page: 'live-pages',
    label: 'Live pieces',
    minRole: 'editor',
    agentSection: 'admin.pipeline',
    fields: Object.freeze(['summary']),
  }),
]);

/** The source ids, in list order. */
export const RECORD_SOURCE_IDS = Object.freeze(RECORD_SOURCES.map((source) => source.id));

/** The entry for an id, or null. Only an id on the list matches, never an inherited name. */
export function recordSourceById(id) {
  return RECORD_SOURCES.find((source) => source.id === id) || null;
}

/**
 * The longest search text, the longest technology name and the longest list
 * of extra field names (`fields`, as one text) a list request may carry.
 */
export const RECORD_QUERY_MAX_CHARS = 100;

/** How many rows a list request gets when it names no limit. */
export const RECORD_LIMIT_DEFAULT = 50;

/** The most rows one list request gets, whatever limit it names. */
export const RECORD_LIMIT_MAX = 200;
