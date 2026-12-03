/**
 * The technology names the record picker shows and filters by (#1985).
 *
 * The picker (components/admin/shared/RecordPicker.jsx) lists another Page's
 * records and can filter them by technology. Two rules about those names
 * are written here, away from the picker's own file.
 *
 * 1. ONE SPELLING FOR A NAME ON THE PROVIDER LIST. The portal's provider
 *    list (config/admin.js PROVIDER_OPTIONS) stores each name with a capital
 *    first letter: 'Azure', 'Aws'. Talks, live pieces and programs store
 *    that spelling. A certification stores its vendor as a lower-case key
 *    from its own list ('azure', 'aws'; lib/certIssuers.js). They are the
 *    same vendors, written two ways. So every name the server gives is read
 *    in the provider list's spelling when the list has that name, whatever
 *    its capitals (`listSpelling`); a name the list does not have ('other',
 *    an issuer typed by hand) is left exactly as it is. Nothing stored is
 *    changed, and the server is not asked to change anything: its filter
 *    already ignores capitals (functions/src/lib/record-sources/list.js), so
 *    asking it for 'Azure' finds the certifications stored as 'azure'.
 *
 * 2. WHERE THE FILTER STARTS. A form that knows what it is about can name
 *    the technology the filter should start on, or several in order of
 *    preference (a program's technologies). The filter starts on the first
 *    of them that the chosen source names (`startTechnology`). When the
 *    source names none of them, or the form names none, it starts on "All
 *    technologies". A name on the provider list matches whatever its
 *    capitals, by rule 1; any other name must match letter for letter.
 */
import { PROVIDER_OPTIONS } from '@/config/admin';

/** Each name on the provider list as it is stored, found by the same name in lower case. */
const STORED_BY_LOWER_CASE = new Map(
  PROVIDER_OPTIONS.map((option) => [option.value.toLowerCase(), option.value])
);

/**
 * A technology name in the provider list's spelling when the list has it,
 * whatever its capitals ('azure' and 'AZURE' are both read as 'Azure'). Any
 * other value is answered as it is.
 */
export function listSpelling(name) {
  if (typeof name !== 'string') return name;
  return STORED_BY_LOWER_CASE.get(name.trim().toLowerCase()) ?? name;
}

/**
 * One row with its technology, and its list of them when it has one, in the
 * list's spelling. A row that already has that spelling is handed back as it
 * is, the very same object, so nothing about it changes for the form.
 */
function rowInListSpelling(row) {
  const changes = {};
  const technology = listSpelling(row.technology);
  if (technology !== row.technology) changes.technology = technology;
  if (Array.isArray(row.technologies) && row.technologies.some((n) => listSpelling(n) !== n)) {
    changes.technologies = row.technologies.map(listSpelling);
  }
  return Object.keys(changes).length > 0 ? { ...row, ...changes } : row;
}

/**
 * One answer of `loadRecords` (lib/recordSources.js) with every technology
 * name in the provider list's spelling: each row's own, and the list of
 * names the source uses, each once. The rows keep their order, and so do
 * the names.
 *
 * @param {{ rows: object[], total: number, technologies: string[] }} answer
 * @returns {{ rows: object[], total: number, technologies: string[] }}
 */
export function inListSpelling(answer) {
  return {
    ...answer,
    rows: answer.rows.map(rowInListSpelling),
    technologies: [...new Set(answer.technologies.map(listSpelling))],
  };
}

/** A form's preference as a list of names, in its order: one name, several, or none. */
function preferredNames(preferred) {
  const names = Array.isArray(preferred) ? preferred : [preferred];
  return names.filter((name) => typeof name === 'string' && name.trim());
}

/** Whether a form named any technology to start on. */
export const hasPreference = (preferred) => preferredNames(preferred).length > 0;

/**
 * The technology the picker's filter starts on: the first of the form's
 * preferred names, in the form's order, that the source names. '' when the
 * source names none of them or the form named none, which is "All
 * technologies".
 *
 * `named` is the source's own list of technologies, already in the provider
 * list's spelling (`inListSpelling`). The answer is one of its entries, so
 * it is always a value the pull-down lists.
 *
 * @param {string|string[]|null|undefined} preferred one name, or several in order of preference
 * @param {string[]} named the technologies the chosen source names
 * @returns {string}
 */
export function startTechnology(preferred, named) {
  const wanted = preferredNames(preferred).map(listSpelling);
  return wanted.find((name) => named.includes(name)) || '';
}
