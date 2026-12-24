/**
 * An evidence item filled from a document's reading (2026-12-24): which
 * boxes of the form a reading can fill, how the server's `fields` become the
 * text those boxes hold, and which boxes are still empty afterwards. The
 * rule for what a reading may write is scanFill.js. No React;
 * evidenceScan.test.js pins it.
 */
import { fillBoxes, fillWords } from '@/components/admin/shared/vault-files/scanFill';

const METRICS = ['reach', 'attendees', 'views', 'credits'];

/** The boxes a reading can fill, with the label each has on the form. */
export const SCAN_BOXES = Object.freeze([
  ['title', 'Title'],
  ['date', 'Date'],
  ['url', 'URL'],
  ['description', 'Description'],
  ['technology', 'Technology'],
  ['tags', 'Tags'],
  ['reach', 'Reach'],
  ['attendees', 'Attendees'],
  ['views', 'Views'],
  ['credits', 'Credits'],
]);
const LABELS = Object.fromEntries(SCAN_BOXES);

const text = (value) => (value === null || value === undefined ? '' : String(value));
const joined = (list) => (Array.isArray(list) ? list.map(text).filter(Boolean).join(', ') : '');

/** The form's boxes as one flat record of text. */
export function boxesOf(form) {
  const metrics = Object.fromEntries(METRICS.map((name) => [name, text(form.metrics?.[name])]));
  return {
    title: form.title,
    date: form.date,
    url: form.url,
    description: form.description,
    technology: form.technology,
    tags: form.tags,
    ...metrics,
  };
}

/** The server's `fields` as the text each box would hold; '' where it has nothing. */
export function foundIn(fields) {
  const f = fields && typeof fields === 'object' ? fields : {};
  const metrics = Object.fromEntries(METRICS.map((name) => [name, text(f.metrics?.[name])]));
  return {
    title: text(f.title),
    date: text(f.date),
    url: text(f.url),
    description: text(f.description),
    technology: joined(f.technology),
    tags: joined(f.tags),
    ...metrics,
  };
}

/** The form with a flat patch of boxes written into it. */
export function withBoxes(form, patch) {
  const next = { ...form, metrics: { ...form.metrics } };
  for (const [name, value] of Object.entries(patch)) {
    if (METRICS.includes(name)) next.metrics[name] = value;
    else next[name] = value;
  }
  return next;
}

/**
 * Put one reading into the form.
 * @returns {{ form: object, wrote: object, words: string }}
 */
export function fillEvidence(form, wrote, fields, from) {
  const result = fillBoxes(boxesOf(form), wrote, foundIn(fields), from);
  const labels = (names) => names.map((name) => LABELS[name]);
  return {
    form: withBoxes(form, result.patch),
    wrote: result.wrote,
    words: fillWords(labels(result.filled), labels(result.kept)),
  };
}
