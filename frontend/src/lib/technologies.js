/**
 * The technologies a record can name, and the rules a form keeps them by.
 *
 * A talk (the Speaking Page) and a program (the Ambassador Page) can each
 * say which technologies they are about, as tick boxes from one list. The
 * list and its rules are written here once, so the two forms cannot drift
 * apart. They were the talk form's own until a program gained the field
 * (#1985); speaking-events/eventModel.js still hands them on under the same
 * names.
 *
 * The tick boxes themselves are components/admin/shared/TechnologiesField.jsx.
 */
import { PROVIDER_OPTIONS } from '@/config/admin';

/**
 * The technologies a record can name: the portal's provider list, the one a
 * live piece's provider is chosen from (config/admin.js PROVIDER_OPTIONS).
 * `value` is what is stored ('Aws'), `label` what the form shows ('AWS').
 * The server checks a save against its own copy of the list
 * (functions/src/lib/cms/technology-list.js), and
 * functions/src/lib/docker-cms.test.js holds the two copies together.
 */
export const TECHNOLOGY_OPTIONS = PROVIDER_OPTIONS;

/**
 * A list of technologies kept to the ones on the list, each once, in the
 * list's own order. The order is fixed so that ticking a box and unticking
 * it again leaves the form exactly as it was opened.
 */
export function cleanTechnologies(values) {
  const chosen = new Set(Array.isArray(values) ? values : []);
  return TECHNOLOGY_OPTIONS.map((option) => option.value).filter((value) => chosen.has(value));
}

/**
 * The entries of the list a record names, each with the label its tick box
 * shows ('AWS' for the stored 'Aws'), in the list's own order. A table that
 * shows a record's technologies reads its words from here, so they are the
 * form's words (#1967). A name that is not on the list is left out, as the
 * form leaves it out.
 *
 * @param {string[]} [values] the names as stored; anything that is not a list counts as none
 * @returns {{ value: string, label: string }[]}
 */
export function chosenTechnologyOptions(values) {
  const chosen = new Set(cleanTechnologies(values));
  return TECHNOLOGY_OPTIONS.filter((option) => chosen.has(option.value));
}

/** The list with one technology added or taken out, as a tick box changes it. */
export function toggleTechnology(values, value, on) {
  const others = (Array.isArray(values) ? values : []).filter((entry) => entry !== value);
  return cleanTechnologies(on ? [...others, value] : others);
}

/**
 * Whether two lists name the same technologies, whatever their order. A
 * value that is not a list (a record saved before the field existed has
 * none) counts as an empty list.
 */
export function sameTechnologies(one, other) {
  const a = cleanTechnologies(one);
  const b = cleanTechnologies(other);
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

/**
 * The `technologies` part of a save: the list chosen on the form, and only
 * when it differs from the list the record was opened with. Unchanged, the
 * key is left out altogether, so the save (a merge) leaves the stored list
 * as it is. A new record was opened with none, so it sends the list only
 * once a box is ticked; unticking the last box of a record that had some
 * sends `[]`.
 *
 * WHY NOT SEND IT EVERY TIME. The browser's code and the server's are put
 * live separately, the server by hand, so for a while a form talks to a
 * server that does not know the field yet, and that server refuses a save
 * that names a field it does not know. Leaving the key out keeps every other
 * save working in that window. It also means opening and saving an older
 * record does not store an empty list on it.
 *
 * @param {{ technologies?: string[] }} form the form as it is now
 * @param {{ technologies?: string[] }|null} [opened] the record, or the form, as it was opened; none for a new record
 * @returns {{ technologies?: string[] }}
 */
export function technologiesChange(form, opened) {
  const chosen = cleanTechnologies(form.technologies);
  return sameTechnologies(chosen, opened?.technologies) ? {} : { technologies: chosen };
}
