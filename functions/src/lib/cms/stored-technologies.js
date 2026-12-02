/**
 * stored-technologies.js: how the `technologies` a record has stored are
 * read back, written once for every kind of record that has the field (a
 * talk, and a program on the Ambassador Page).
 *
 * What a save may put there is checked in technology-list.js. This file is
 * apart from it on purpose and imports nothing: ambassador/import-readers.js
 * reads a talk's list through it, and tests on the website side load that
 * file directly, so nothing here may pull in the rest of the server.
 */

/**
 * The technologies a stored record names, as a list: text only, trimmed,
 * each once, in the stored order. Empty for a record that names none, which
 * is every record saved before its kind had the field. Reading never fails
 * on an odd stored value; it leaves the odd entry out.
 */
export function namedTechnologies(doc) {
  const stored = Array.isArray(doc?.technologies) ? doc.technologies : [];
  const named = stored
    .filter((entry) => typeof entry === 'string')
    .map((entry) => entry.trim())
    .filter(Boolean);
  return [...new Set(named)];
}
