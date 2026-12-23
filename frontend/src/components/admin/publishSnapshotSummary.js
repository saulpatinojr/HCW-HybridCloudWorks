/**
 * The one line the Publish snapshot button shows after a publish: how many
 * certifications and events were written, what happened to old badges, and,
 * once the server says so, how many talks were held back.
 *
 * A talk ticked for display whose own status is idea, proposed, declined or not going
 * is not published. The server names the number as
 * `heldBackByStatus.speakerevents`, and only when it is above zero; an older
 * server does not send the field, and the line then reads as it always did.
 */

/** A whole number above zero, or 0 for anything else. */
function countOf(value) {
  return Number.isInteger(value) && value > 0 ? value : 0;
}

function badgesPart(legacy) {
  if (!legacy) return '';
  const missing = legacy.missing?.length ? ` · still missing: ${legacy.missing.length}` : '';
  return ` · Badges re-pointed: ${legacy.repointed}${missing}`;
}

function heldBackPart(result) {
  const held = countOf(result.heldBackByStatus?.speakerevents);
  if (!held) return '';
  const talks = held === 1 ? '1 talk' : `${held} talks`;
  return ` · Not published (marked idea, proposed, declined or not going): ${talks}`;
}

/** @param {object} result the publish route's answer */
export function publishSummary(result) {
  const counts = `Certifications: ${result.certifications} · Events: ${result.speakerevents}`;
  return `${counts}${badgesPart(result.legacyBadges)}${heldBackPart(result)}`;
}
