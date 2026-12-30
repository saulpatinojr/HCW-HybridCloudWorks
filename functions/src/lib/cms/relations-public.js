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
 * WHAT COUNTS AS PUBLIC, for each source:
 *
 *   content         a piece the public site's own rule lets a visitor open
 *                   (the record picker's reader holds every row to it)
 *   designs         a built-in design: each has a page on the site
 *   labs            a lab that is open today; one that is not open yet is
 *                   left out
 *   certifications  a certification ticked for display, by the same
 *                   function that decides what the published list carries
 *                   (snapshots-publish.js sanitizeCertification). Its name
 *                   and verify link are the ones that function publishes
 *   speaking        a talk that function's twin publishes
 *                   (snapshots-speaker-event.js sanitizeSpeakerEvent), by
 *                   the name and event page it publishes. The talk's slides
 *                   link is never used here: that function withholds it in
 *                   some cases
 *
 * The first three are read with the record picker's own read, which lists
 * only what is public. The last two read the records named, by id, and
 * pass each through its publish function.
 *
 * A source that cannot be read leaves its records out. A visitor's page is
 * never failed, and nothing is shown that could not be checked. Nothing is
 * written, and nothing is logged.
 */
import { wholeAddress } from './piece-address.js';
import { readRecordRows } from '../record-sources/list.js';
import { sanitizeCertification, sanitizeSpeakerEvent } from '../snapshots-publish.js';
import { cleanRelations } from './relation-rules.js';

const text = (value) => (typeof value === 'string' ? value.trim() : '');

/** A named public record, or null when it has no name to show. */
const publicFacts = (title, url) =>
  text(title) ? { title: text(title), url: wholeAddress(url) || null } : null;

/** What a certification's published row says, or null when it is not displayed. */
function certificationFacts(doc) {
  const published = sanitizeCertification(doc);
  return published ? publicFacts(published.name, published.verifyUrl) : null;
}

/** What a talk's published row says, or null when it is not published (a hidden talk's marker is not one). */
function talkFacts(doc) {
  const published = sanitizeSpeakerEvent(doc);
  return published?.display === true ? publicFacts(published.name, published.eventUrl) : null;
}

/** The sources whose records are read by id and passed through their publish function. */
const PUBLISHED_BY_ID = Object.freeze({
  certifications: Object.freeze({ container: 'certifications', facts: certificationFacts }),
  speaking: Object.freeze({ container: 'speakerevents', facts: talkFacts }),
});

const BY_ID_QUERY = 'SELECT * FROM c WHERE ARRAY_CONTAINS(@ids, c.id)';

/** The public facts of the records named, by id, for a source read by id. */
async function publishedById(store, { container, facts }, ids) {
  const docs = await store.queryDocs(container, BY_ID_QUERY, [{ name: '@ids', value: ids }]);
  const known = (docs || []).filter((doc) => ids.includes(String(doc?.id)));
  return new Map(known.map((doc) => [String(doc.id), facts(doc)]));
}

/** The public facts of a source the record picker lists only public rows of, by id. */
async function listedPublic(store, source) {
  const rows = (await readRecordRows(store, source)) || [];
  return new Map(rows.map((row) => [String(row.id), publicFacts(row.title, row.url)]));
}

/** One source's public records among the ids named; empty when the source cannot be read. */
async function publicOfSource(store, source, ids) {
  try {
    const byId = Object.hasOwn(PUBLISHED_BY_ID, source) ? PUBLISHED_BY_ID[source] : null;
    return byId ? await publishedById(store, byId, ids) : await listedPublic(store, source);
  } catch {
    // Left out: nothing is shown that could not be checked.
    return new Map();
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
 * @param {{ queryDocs: Function }} store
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
