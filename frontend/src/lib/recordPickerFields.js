/**
 * The record picker's extra fields, worked out without any drawing (#1984):
 * which fields to ask a source for, what one read asks the server, and what
 * the search box is called. `RecordPicker`
 * (components/admin/shared/RecordPicker.jsx) is the only caller; the rules
 * live here so they can be tested on their own.
 */
import { recordSourceById } from '@/lib/recordSources';

const NO_NAMES = Object.freeze([]);

/**
 * What the search box calls each extra field it also looks in: the word that
 * follows "Search titles and". One entry for every field a source lists
 * (lib/recordSources.js RECORD_SOURCES); recordPickerFields.test.js fails
 * when a source names a field that has no words here.
 */
export const FIELD_WORDS = Object.freeze({
  summary: 'summaries',
  examCode: 'exam codes',
  studyGuideUrl: 'study guide links',
});

/**
 * The extra fields to ask this source for: the names the form gave (`fields`,
 * and the one it shows on each row, `detailField`) that this source has, in
 * the source's own order, each once. A name the source does not have is left
 * out, so the search box never says it searches something the server will
 * not.
 *
 * Answered as one piece of text with commas between the names ("summary",
 * or '' for none), not as a list: the same names then compare as equal from
 * one draw to the next, so a form that writes `fields={['summary']}` afresh
 * on every draw does not start a new read each time.
 *
 * @param {string} source a record source id
 * @param {string[]} [fields] the names the form asked for
 * @param {string} [detailField] the one field the form shows on each row
 * @returns {string}
 */
export function askedFields(source, fields, detailField) {
  const wanted = new Set([...(Array.isArray(fields) ? fields : NO_NAMES), detailField]);
  const own = recordSourceById(source)?.fields || NO_NAMES;
  return own.filter((name) => wanted.has(name)).join(',');
}

/** The names in that piece of text, as a list. */
export const namesIn = (asked) => (asked ? asked.split(',') : NO_NAMES);

/**
 * What one read asks the server for. `fields` is left off altogether when
 * nothing extra is asked for, so that request is the one the picker has
 * always sent.
 *
 * @param {{ q: string, technology: string, limit: number }} options
 * @param {string} asked the answer of `askedFields`
 */
export function readOptions(options, asked) {
  return asked ? { ...options, fields: namesIn(asked) } : options;
}

/**
 * "Search titles", or "Search titles, summaries and exam codes": what the
 * search text is looked for in.
 *
 * @param {string} asked the answer of `askedFields`
 * @returns {string}
 */
export function searchLabel(asked) {
  const words = ['titles', ...namesIn(asked).map((name) => FIELD_WORDS[name] || name)];
  const last = words.pop();
  return `Search ${words.length > 0 ? `${words.join(', ')} and ` : ''}${last}`;
}
