/**
 * A certification's prerequisites: the other certifications that come
 * before it. The certification keeps a LIST OF IDS, never a copy of a name
 * or a date, so each certification is kept once and a prerequisite always
 * shows what its own record says today (.claude/CLAUDE.md, "A record is kept
 * once; another Page links to it and reads it live").
 *
 * The link goes one way (owner decision 2026-12-26): A lists B, and B's
 * record is not changed. Only the shape is checked here. An id whose
 * certification is later deleted stays in the list and is passed over
 * wherever the list is read, so a deletion breaks nothing.
 */

/** How many prerequisites one certification keeps. */
export const PREREQUISITES_MAX = 20;

/** A certification's id as the store spells one. */
const ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

/**
 * The ids a certification may keep as prerequisites: each once, in the
 * order sent, never the certification's own id, at most PREREQUISITES_MAX.
 * @param {unknown} value what the request sent
 * @param {string|null} ownId the id of the certification being saved, when it has one
 */
export function cleanPrerequisites(value, ownId = null) {
  if (!Array.isArray(value)) return [];
  const kept = [];
  for (const item of value) {
    const id = typeof item === 'string' ? item.trim() : '';
    if (!ID_PATTERN.test(id) || id === ownId || kept.includes(id)) continue;
    kept.push(id);
  }
  return kept.slice(0, PREREQUISITES_MAX);
}

/** A step of the certification save rules: the field cleaned in place when the body sends it. */
export function cleanCertPrerequisites(out, existing) {
  if ('prerequisites' in out) {
    out.prerequisites = cleanPrerequisites(out.prerequisites, existing?.id ?? null);
  }
  return null;
}
