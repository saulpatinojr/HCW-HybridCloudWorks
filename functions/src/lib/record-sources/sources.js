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
 *     switch is on for that key, and for no key at all where a source names
 *     no switch (`agentSectionOf` below);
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
 *                 Page (agent-content/keys.js CAPABILITIES), or null when
 *                 this route lists the source to no agent key ("A SOURCE
 *                 THE PICKER LISTS TO NO AGENT KEY", below)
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
 *                   `studyGuideUrl`: the link to the exam's study guide (the
 *                   page that lists its weighted skill areas), a whole
 *                   `https://` address, or '' when the certification stores
 *                   none or stores something the study guide run would
 *                   refuse. The row's own `url` is still the verify link
 *
 * readers.js says how each is read, and readers.test.js fails when the
 * names here and the readers there differ.
 *
 * A SOURCE THE PICKER LISTS TO NO AGENT KEY (#1984). A source says which
 * switch on an agent key opens it. A source that names none
 * (`agentSection: null`) is refused to every key by the record picker,
 * whatever the key's switches say. `agentSectionOf` below is the one place
 * that answers "which switch, if any": the route table
 * (agent-content/admin-access.js) and the handlers' own check
 * (agent-access.js) both ask it, so a source without a switch is opened by
 * neither. That is a rule about this route and the routes that take a
 * source name; other Pages' own routes are not this file's business.
 * Opening such a source to a key here later is a decision of its own: a
 * switch named on its entry.
 *
 *   recordings      the Recording Hub's stored recordings that have a
 *                   transcript. A row is the title and the day the
 *                   recording was stored; it has no link (the audio is not
 *                   kept) and no technology. The transcript is never part
 *                   of a row, of the search or of an extra field: a form
 *                   that needs it reads the one recording picked, by id,
 *                   from the Recording Hub's own route
 *                   (`GET cms/recordings/{id}`,
 *                   admin-integrations/recordings.js). The browser's copy
 *                   of this list has it too (frontend/src/lib/recordSources.js),
 *                   and today only the interview form offers it, to fill
 *                   its Transcript box from the recording picked
 *
 * SOURCES THAT ARE NOT IN THE DATABASE. Two kinds of record are kept as code
 * in the website's half of the repository: the built-in reference designs
 * and the labs. The server reads a short list of them that a script writes
 * (cms/built-in-records.js: id, title, provider, the page's path) and a
 * website test holds to the code. Their readers (readers.js) read that list
 * and never the database.
 *
 *   designs         the reference designs kept in the repository, one row
 *                   for each provider's design. A design that was written
 *                   in the admin and published is a live piece, and is
 *                   picked from `content`: it is one record, so it is in
 *                   one source. When such a piece is published at a
 *                   built-in design's own address, the picker leaves the
 *                   built-in one out (readers.js)
 *   labs            the labs a visitor can open today. A lab that is not
 *                   open yet (`coming`) is not a row
 *
 * Both are public pages of the site, so a row says nothing a visitor cannot
 * read. `designs` belongs to Live Pages and `labs` to the Labs Page, and
 * each is opened to an agent key by that Page's own switch.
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
    fields: Object.freeze(['examCode', 'studyGuideUrl']),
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
  // Only recordings that have a transcript, and never the transcript itself
  // (readers.js). It names no switch, so the picker refuses it to every
  // agent key.
  Object.freeze({
    id: 'recordings',
    page: 'recording-hub',
    label: 'Recordings',
    minRole: 'editor',
    agentSection: null,
    fields: Object.freeze([]),
  }),
  // The reference designs kept in the repository (cms/built-in-records.js).
  Object.freeze({
    id: 'designs',
    page: 'live-pages',
    label: 'Built-in designs',
    minRole: 'editor',
    agentSection: 'admin.pipeline',
    fields: Object.freeze([]),
  }),
  // The labs a visitor can open today (cms/built-in-records.js).
  Object.freeze({
    id: 'labs',
    page: 'labs',
    label: 'Labs',
    minRole: 'editor',
    agentSection: 'admin.enhanced',
    fields: Object.freeze([]),
  }),
]);

/**
 * The sources the evidence import can file from (ambassador/import-readers.js
 * IMPORT_READERS), by id. It is written here, in the file that imports
 * nothing, so the agent key table can open its two import routes for these
 * names and no others; readers.test.js fails when it and the import's own
 * list differ. A source that is only picked from (the recordings, the
 * built-in designs, the labs) is not on it.
 */
export const IMPORT_SOURCE_IDS = Object.freeze(['speaking', 'certifications', 'content']);

/** The source ids, in list order. */
export const RECORD_SOURCE_IDS = Object.freeze(RECORD_SOURCES.map((source) => source.id));

/** The entry for an id, or null. Only an id on the list matches, never an inherited name. */
export function recordSourceById(id) {
  return RECORD_SOURCES.find((source) => source.id === id) || null;
}

/**
 * The switch on an agent key that lets it list a source, or null: for a name
 * that is not a source, and for a source that names no switch, which the
 * picker refuses to every agent key. Everything in the picker that decides
 * whether a key may list a source asks here.
 */
export function agentSectionOf(id) {
  const section = recordSourceById(id)?.agentSection;
  return typeof section === 'string' && section ? section : null;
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
