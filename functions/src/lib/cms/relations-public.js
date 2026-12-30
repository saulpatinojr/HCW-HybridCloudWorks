/**
 * relations-public.js: what a published piece covers, as a visitor may be
 * told it.
 *
 * A piece's stored `relations` (relation-rules.js) is never sent to a
 * visitor as it is. The public answer for one piece carries a list built
 * here: each related record's name and link, and ONLY for a record that is
 * itself public. Anything else is left out without a word, as a piece that
 * is not published answers "not found".
 *
 * NOTHING IS PUBLIC UNLESS THIS FILE SAYS HOW. PUBLIC_SOURCES below has one
 * entry for each relation source, and the entry is the only way a record of
 * that source reaches a visitor. A source with no entry answers nothing, so
 * a source added to the list of relation sources is not public until
 * someone writes its entry here. relations-public.test.js fails when a
 * relation source has none.
 *
 *   content         a piece the public site's own rule lets a visitor open,
 *                   read by id and held to that rule (relation-targets.js)
 *   designs         a built-in design: each has a page on the site
 *   labs            a lab that is open today; one that is not open yet is
 *                   left out
 *   certifications  a certification in the PUBLISHED list: the snapshot the
 *                   owner's Publish button writes (`_snapshots`), which is
 *                   what the public Certifications page reads. Its name and
 *                   verify link are the ones in that snapshot
 *   speaking        a talk in the published list of talks, by the name and
 *                   event page in that snapshot. The talk's slides link is
 *                   never used here
 *
 * WHY THE SNAPSHOT AND NOT THE RECORD. A certification or a talk is ticked
 * for display in the admin first and reaches visitors only when the owner
 * presses Publish. Reading the live record would name it, or its new name,
 * before that. The snapshot is the published copy, so a record is named
 * here exactly when the public page already names it, by the name that
 * page shows. One point read for each of the two sources.
 *
 * A source that cannot be read, or does not answer in time, leaves its
 * records out. A visitor's page is never failed, and nothing is shown that
 * could not be checked. Nothing is written, and nothing is logged.
 */
import { wholeAddress } from './piece-address.js';
import { cleanRelations } from './relation-rules.js';
import { RELATION_READ_MS, rowsOfSource, within } from './relation-targets.js';

const text = (value) => (typeof value === 'string' ? value.trim() : '');

/** A named public record, or null when it has no name to show. */
const publicFacts = (title, url) =>
  text(title) ? { title: text(title), url: wholeAddress(url) || null } : null;

/** The public facts of a source the record picker lists only public rows of, for the ids named. */
async function fromPickerRows(store, source, ids) {
  const rows = await rowsOfSource(store, source, ids);
  return new Map([...rows].map(([id, row]) => [id, publicFacts(row.title, row.url)]));
}

/** The items of one published snapshot, or none when there is no snapshot yet. */
async function snapshotItems(store, snapshotId) {
  const doc = await within(RELATION_READ_MS, store.readDoc('_snapshots', snapshotId, snapshotId));
  return Array.isArray(doc?.items) ? doc.items : [];
}

/** A reader of one published snapshot: the public facts of the items named, by id. */
const fromSnapshot = (snapshotId, factsOf) => async (store, _source, ids) => {
  const listed = (await snapshotItems(store, snapshotId)).filter((item) => ids.includes(String(item?.id)));
  return new Map(listed.map((item) => [String(item.id), factsOf(item)]));
};

/** A published talk. A talk that is hidden leaves a marker in the snapshot (`display: false`), which is not one. */
const talkFacts = (item) => (item.display === true ? publicFacts(item.name, item.eventUrl) : null);

/** A published certification. */
const certificationFacts = (item) =>
  item.display === true ? publicFacts(item.name, item.verifyUrl) : null;

/**
 * How each relation source's records are read for a visitor. The header
 * says what each means. A source that is not here answers nothing.
 */
export const PUBLIC_SOURCES = Object.freeze({
  content: fromPickerRows,
  designs: fromPickerRows,
  labs: fromPickerRows,
  certifications: fromSnapshot('certifications', certificationFacts),
  speaking: fromSnapshot('speakerevents', talkFacts),
});

const NOTHING = new Map();

/**
 * One source's public records among the ids named. Empty for a source with
 * no entry above, and for one that cannot be read. `sources` is a parameter
 * so a test can show what a source without an entry answers.
 */
export async function publicOfSource(store, source, ids, sources = PUBLIC_SOURCES) {
  const read = Object.hasOwn(sources, source) ? sources[source] : null;
  if (!read) return NOTHING;
  try {
    return await read(store, source, ids);
  } catch {
    // Left out: nothing is shown that could not be checked.
    return NOTHING;
  }
}

/** The ids each source is named with, as source → ids. */
function idsBySource(refs) {
  const grouped = new Map();
  for (const ref of refs) grouped.set(ref.source, [...(grouped.get(ref.source) || []), ref.id]);
  return grouped;
}

/**
 * What a published piece covers, for a visitor: `{ source, id, title, url }`
 * for each related record that is itself public, in the stored order. Empty
 * for a piece with no relations.
 *
 * @param {{ queryDocs: Function, readDoc: Function }} store
 * @param {object} doc the stored piece
 * @returns {Promise<Array<{ source: string, id: string, title: string, url: string|null }>>}
 */
export async function publicRelationsOf(store, doc) {
  const refs = cleanRelations(doc?.relations);
  if (refs.length === 0) return [];
  const sources = [...idsBySource(refs)];
  const read = await Promise.all(sources.map(([source, ids]) => publicOfSource(store, source, ids)));
  const facts = new Map(sources.map(([source], index) => [source, read[index]]));
  return refs.flatMap((ref) => {
    const known = facts.get(ref.source)?.get(ref.id);
    return known ? [{ ...ref, ...known }] : [];
  });
}
