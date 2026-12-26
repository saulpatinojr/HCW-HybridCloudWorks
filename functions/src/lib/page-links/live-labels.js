/**
 * live-labels.js — the name a piece's "sent from" chip shows is read from
 * the record itself, each time an answer is given.
 *
 * WHY. A piece another Page sent keeps `originRef`, and with it the record's
 * name as it was when the piece was sent (origin-ref.js). The record's Page
 * owns that name. When a program, talk, certification or recording is
 * renamed, the kept copy goes stale and every chip in the Pipeline shows the
 * old name. The rule is "a record is kept once; another Page links to it and
 * reads it live" (.claude/CLAUDE.md, "How the admin Pages connect"; owner
 * decision 2026-12-25, applied here on the owner's word of 2026-12-26).
 *
 * WHAT IT DOES. Finds every `originRef` in a JSON answer, reads the records
 * they name in ONE query for each Page however many pieces name them, and
 * puts each record's current name in the reference's `label`. Only the
 * fields the name is worked out from are read (`labelFields` in
 * origin-pages.js): never a recording's transcript or anything else of the
 * record. Nothing is written: the stored `label` stays as it was, and is
 * what an answer shows when the record is gone, deleted, has no name, is
 * past the cap, or the read fails or takes longer than LABEL_READ_MS. A
 * name on a chip is never worth holding an answer for.
 *
 * WHO SEES IT. Run after the hidden references are taken out
 * (answer-clean-up.js), so a record on a Page that is hidden from the caller
 * is never read for that caller. Nothing is logged here.
 */
import { ORIGIN_PAGES, trimmedLabel } from "./origin-pages.js";

/** Records read for one Page in one answer; a reference past this keeps the name it has. */
export const MAX_LABELLED_RECORDS = 500;

/** How long one Page's names are waited for. A slower read is left behind and the kept names are shown. */
export const LABEL_READ_MS = 1500;

/** `work`, or a rejection once `ms` have passed. The timer is cleared either way. */
function within(ms, work) {
  let timer;
  const late = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error("label read timed out")), ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

const isObject = (value) => value !== null && typeof value === "object";

/** A value that is a reference to a record on a Page in the list. */
const isListedPage = (page) => typeof page === "string" && Object.hasOwn(ORIGIN_PAGES, page);
const isRecordId = (id) => typeof id === "string" && id !== "";
const isRef = (value) => isObject(value) && isListedPage(value.page) && isRecordId(value.id);

/** Every reference in `value`, however deep it sits, added to `found` as page → ids. */
function collectRefs(value, found) {
  if (!isObject(value)) return found;
  if (Array.isArray(value)) {
    for (const entry of value) collectRefs(entry, found);
    return found;
  }
  for (const [key, entry] of Object.entries(value)) {
    if (key !== "originRef") collectRefs(entry, found);
    else if (isRef(entry)) {
      if (!found.has(entry.page)) found.set(entry.page, new Set());
      found.get(entry.page).add(entry.id);
    }
  }
  return found;
}

/** The query that reads one Page's records by id: the fields its name comes from, and no more. */
export function labelQueryFor(page) {
  const fields = ["id", "softDeletedAt", ...(ORIGIN_PAGES[page].labelFields || [])];
  return `SELECT ${fields.map((field) => `c.${field}`).join(", ")} FROM c WHERE ARRAY_CONTAINS(@ids, c.id)`;
}

/** One Page's current names, by record id. A record with no name to give is left out. */
async function labelsOfPage(store, page, ids) {
  const wanted = [...ids].slice(0, MAX_LABELLED_RECORDS);
  const docs = await store.queryDocs(ORIGIN_PAGES[page].container, labelQueryFor(page), [
    { name: "@ids", value: wanted },
  ]);
  const names = new Map();
  for (const doc of docs || []) {
    if (!ids.has(doc?.id)) continue;
    // The Page's own check, with no part: a deleted record is refused there.
    const label = trimmedLabel(ORIGIN_PAGES[page].check(doc, null).label);
    // A record with no name is labelled with its id there. The name the
    // piece kept reads better than an id, so it stays.
    if (label && label !== doc.id) names.set(doc.id, label);
  }
  return names;
}

/**
 * The current name of each record named, as page → (id → name). A Page whose
 * read fails is left out, so its references keep the name they have.
 *
 * @param {{ queryDocs: Function }} store
 * @param {Map<string, Set<string>>} refs
 */
async function currentLabels(store, refs) {
  const labels = new Map();
  await Promise.all(
    [...refs].map(async ([page, ids]) => {
      try {
        labels.set(page, await within(LABEL_READ_MS, labelsOfPage(store, page, ids)));
      } catch {
        // The kept name is shown instead; an answer is never failed or held for a label.
      }
    }),
  );
  return labels;
}

/** `value` with each reference's `label` set to the record's current name; `changed.any` says whether one moved. */
function relabelled(value, labels, changed) {
  if (!isObject(value)) return value;
  if (Array.isArray(value)) return value.map((entry) => relabelled(entry, labels, changed));
  const out = {};
  for (const [key, entry] of Object.entries(value)) {
    const name = key === "originRef" && isRef(entry) ? labels.get(entry.page)?.get(entry.id) : undefined;
    if (name === undefined) out[key] = key === "originRef" ? entry : relabelled(entry, labels, changed);
    else {
      if (entry.label !== name) changed.any = true;
      out[key] = { ...entry, label: name };
    }
  }
  return out;
}

/**
 * Plain JSON data with every reference's `label` read from its record. The
 * same value when it holds no reference or no name has changed.
 *
 * @param {{ queryDocs: Function }} store
 * @param {unknown} value
 */
export async function withLiveOriginLabels(store, value) {
  const refs = collectRefs(value, new Map());
  if (refs.size === 0 || typeof store?.queryDocs !== "function") return value;
  const changed = { any: false };
  const out = relabelled(value, await currentLabels(store, refs), changed);
  return changed.any ? out : value;
}

/**
 * A route answer (`{ status, headers, body }` with a JSON body) with its
 * references' labels read live. Any other answer, and one in which no name
 * has changed, is returned as it is.
 */
export async function answerWithLiveOriginLabels(store, response) {
  if (typeof response?.body !== "string" || !response.body.includes('"originRef"')) return response;
  let body;
  try {
    body = JSON.parse(response.body);
  } catch {
    return response;
  }
  const live = await withLiveOriginLabels(store, body);
  return live === body ? response : { ...response, body: JSON.stringify(live) };
}
