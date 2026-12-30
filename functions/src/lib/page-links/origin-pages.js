/**
 * origin-pages.js — the list of admin Pages that may send work into the
 * Pipeline (#1886), and how each one's reference is checked.
 *
 * Kept apart from origin-ref.js on purpose: this file imports nothing, so the
 * browser's mirror test (frontend/src/lib/pageLinks.test.js) can read the list
 * without loading the database client or the agent key code, which the
 * frontend's own CI job does not install. Add a Page here, then follow the
 * checklist in .claude/CLAUDE.md, "How the admin Pages connect".
 */

/** Labels are trimmed and capped at this length. */
export const MAX_LABEL_CHARS = 200;

export const trimmedLabel = (value) =>
  String(value || "")
    .trim()
    .slice(0, MAX_LABEL_CHARS);

/**
 * Whether a stored record counts as deleted. Speaking and Certifications
 * delete a record outright today, so a missing record is the usual case;
 * a `softDeletedAt` stamp (from a restore or a hand edit) is refused the
 * same way, as the Pipeline and Ambassador treat it.
 */
const isDeleted = (doc) => ![undefined, null, "", false].includes(doc?.softDeletedAt);

/**
 * A check for a Page whose records have a name and no parts: refuses a
 * missing or deleted record and any `part`, and labels the reference with
 * the first non-empty name field.
 */
function namedRecordCheck({ missing, noParts, nameFields }) {
  return (doc, part) => {
    if (!doc || isDeleted(doc)) return { refusal: missing };
    if (part) return { refusal: noParts };
    const name = nameFields.map((field) => trimmedLabel(doc[field])).find(Boolean);
    return { label: name || doc.id };
  };
}

/**
 * The Pages that may send work into the Pipeline, by nav id.
 *
 *   container    the Cosmos container the record lives in (partition key /id)
 *   agentSection the switch on the agent key that lets it read this Page
 *                (agent-content/keys.js CAPABILITIES). A reference names a record
 *                and returns its name, so the agent key may send one only when it could
 *                read the Page anyway (review of #1886). `null` when no switch
 *                opens the Page to any key: such a reference is refused to
 *                every key and left out of every answer a key reads, as the
 *                record picker treats a source that names no switch.
 *   ideaOrigin   the taxonomy id a draft from this Page gets when the caller names
 *                none (functions/src/lib/cms/taxonomy.js DEFAULT_IDEA_ORIGINS)
 *   check(doc, part)  the record's label, or a sentence saying why the reference
 *                is refused. `doc` is null when no record has the id.
 *   labelFields  the fields `check` works the label out from, besides `id` and
 *                `softDeletedAt`. An answer reads only these when it shows the
 *                record's current name (live-labels.js), so keep the list and
 *                `check` in step: a field `check` reads that is not listed
 *                reads as missing there.
 *   hiddenFields (optional) other fields of a content document that name a
 *                record on this Page. A caller from whom the Page is hidden
 *                gets an answer without them, as it gets one without the
 *                `originRef` (origin-ref.js, withoutHiddenOrigins).
 */
export const ORIGIN_PAGES = Object.freeze({
  ambassador: Object.freeze({
    container: "ambassador",
    agentSection: "admin.spotlight",
    ideaOrigin: "ambassador-requirement",
    labelFields: Object.freeze(["docType", "name"]),
    check(doc, part) {
      if (!doc || doc.docType !== "program" || doc.softDeletedAt) {
        return { refusal: "No Ambassador program has that id." };
      }
      if (part) {
        const ids = (
          Array.isArray(doc.requirements) ? doc.requirements : []
        ).map((requirement) => requirement?.id);
        if (!ids.includes(part)) {
          return { refusal: `The program has no requirement "${part}".` };
        }
      }
      return { label: trimmedLabel(doc.name) || doc.id };
    },
  }),
  // A talk (a stored speaking event, from Sessionize or entered by hand):
  // its recap or write-up. The names are the ones the Speaking Page shows
  // and the evidence import reads (ambassador/import-readers.js).
  speaking: Object.freeze({
    container: "speakerevents",
    agentSection: "admin.spotlight",
    ideaOrigin: "speaker-engagement",
    labelFields: Object.freeze(["eventName", "name", "title"]),
    check: namedRecordCheck({
      missing: "No stored talk has that id.",
      noParts: "A talk has no parts to name.",
      nameFields: ["eventName", "name", "title"],
    }),
  }),
  // A certification: study notes, or what was learned for it. `name` is the
  // one field the Certifications Page requires (admin-crud/certification-rules.js).
  certifications: Object.freeze({
    container: "certifications",
    agentSection: "admin.spotlight",
    ideaOrigin: "certification-objective",
    labelFields: Object.freeze(["name"]),
    check: namedRecordCheck({
      missing: "No certification has that id.",
      noParts: "A certification has no parts to name.",
      nameFields: ["name"],
    }),
  }),
  // A stored recording on the Recording Hub (a pasted transcript, a copy of
  // a Plaud recording, or an upload Plaud transcribed): a piece written from
  // it. The label is the recording's title and never its transcript, which
  // is private text and can be long; a recording with no title is labelled
  // with its id.
  //
  // No agent switch opens it (null). Recordings are private: the Second
  // Brain's switch covers what the Second Brain indexes, and every other way
  // to a recording stays closed to an agent key (ADR 0038, amendment of
  // 2026-12-01: the record picker's `recordings` source names no switch and
  // `cms/recordings` has no row in the key table). A reference names a
  // recording and carries its title, so it is another way to one, and is
  // closed the same way.
  "recording-hub": Object.freeze({
    container: "recordings",
    agentSection: null,
    ideaOrigin: "recording",
    labelFields: Object.freeze(["title"]),
    // An AI draft from a recording also names it in an older field (#2096,
    // owner decision 2026-12-04). Hidden from a key the same way as the
    // reference.
    hiddenFields: Object.freeze(["sourceRecordingId"]),
    check: namedRecordCheck({
      missing: "No stored recording has that id.",
      noParts: "A recording has no parts to name.",
      nameFields: ["title"],
    }),
  }),
  // A record on the Cert tracker (#2436): a study piece, or how the owner
  // passed. The label is the certification's name, never a voucher, a date, a
  // note or a study spark.
  //
  // No agent switch opens it (null). The tracker is the owner's alone: no key
  // reads a record, its reminder rows or its dates, so no key may name one
  // here or see the reference on a piece sent from one.
  "cert-tracker": Object.freeze({
    container: "cert_tracker",
    agentSection: null,
    ideaOrigin: "certification-objective",
    labelFields: Object.freeze(["name"]),
    check: namedRecordCheck({
      missing: "No Cert tracker record has that id.",
      noParts: "A Cert tracker record has no parts to name.",
      nameFields: ["name"],
    }),
  }),
});

/** The nav ids of the Pages above, for the frontend mirror test. */
export const ORIGIN_PAGE_IDS = Object.freeze(Object.keys(ORIGIN_PAGES));
