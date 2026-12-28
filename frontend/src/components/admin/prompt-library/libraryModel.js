/**
 * What the Prompt Library shows, worked out from what the server answers. Pure,
 * so each rule has a test and the components only draw.
 */

/** Whether every word of `query` is somewhere in `texts`. An empty query matches all. */
export function matches(query, texts) {
  const all = texts.filter(Boolean).join(' ').toLowerCase();
  return String(query || '')
    .toLowerCase()
    .split(/\s+/)
    .every((word) => all.includes(word));
}

/** An image set as one row: the prompt it is built on, and how many variations it has. */
export function setRow(set) {
  return {
    name: set.name,
    use: set.purpose || set.description || '',
    prompt: String(set.primaryPrompt || '').trim(),
    variations: set.prompts.length,
    version: set.version,
  };
}

/**
 * The sets in use, as rows. An archived set makes no new pictures, so it is not
 * offered. The set of a style pack is left out too: the pack has its own row.
 */
export const setRows = (library) =>
  (library?.sets || []).filter((set) => !set.archivedAt && set.layout !== 'style-pack').map(setRow);

/** The rules on a written draft, one line each, from Forge Studio's prompt document. */
export function writingRules({ styleRules = {}, extraBannedPhrases = [] }) {
  return [
    styleRules.noEmDash && 'No long dashes.',
    styleRules.noHyphenTells && 'No hyphens used as dashes.',
    ...(styleRules.custom || []),
    extraBannedPhrases.length > 0 && `Never write: ${extraBannedPhrases.join(', ')}.`,
  ].filter(Boolean);
}

/** The writing prompt with its rules under it, as one text to copy. */
export function writingPrompt(prompts) {
  const rules = writingRules(prompts);
  const list = rules.map((rule) => `- ${rule}`).join('\n');
  return [prompts.masterPrompt, list && `Rules:\n${list}`].filter(Boolean).join('\n\n');
}

/** The AI jobs of the site, A to Z, from the server's own list. */
export const jobRows = (catalogue) =>
  Object.entries(catalogue || {})
    .map(([id, { label, description, route }]) => ({ id, label, description, route }))
    .sort((a, b) => a.label.localeCompare(b.label));
