// Which subject each item on the map belongs to, worked out from the tags
// the items already carry. The map gives every subject its own area and
// colour, so the picture says what the notes are about at a glance.
// Pure data only: no DOM, no storage.

// One colour each in the palettes (mapPreferences.js). A seventh subject
// would need a colour too close to one of the six, so the rest is "Other".
export const MAX_SUBJECTS = 6;
export const OTHER = 'other';

const SMALLEST_SUBJECT = 2;

/** The tag that covers the most items not yet placed; ties go by name. */
function widestTag(items) {
  const counts = new Map();
  for (const item of items)
    for (const tag of new Set(item.tags || [])) counts.set(tag, (counts.get(tag) || 0) + 1);
  let best = null;
  for (const [tag, count] of counts) {
    if (count < SMALLEST_SUBJECT) continue;
    if (!best || count > best.count || (count === best.count && tag < best.tag))
      best = { tag, count };
  }
  return best;
}

/**
 * `{ list, of }`: the subjects, largest first, each `{ key, label, index,
 * count }`, and a Map from item id to its subject key (OTHER when no chosen
 * tag fits). Every item belongs to exactly one subject.
 */
export function subjectsOf(nodes) {
  const of = new Map();
  const list = [];
  let left = nodes;
  while (list.length < MAX_SUBJECTS) {
    const best = widestTag(left);
    if (!best) break;
    list.push({ key: `tag:${best.tag}`, label: best.tag, index: list.length, count: best.count });
    const rest = [];
    for (const node of left) {
      if ((node.tags || []).includes(best.tag)) of.set(node.id, `tag:${best.tag}`);
      else rest.push(node);
    }
    left = rest;
  }
  for (const node of left) of.set(node.id, OTHER);
  if (left.length) list.push({ key: OTHER, label: 'Other', index: null, count: left.length });
  return { list, of };
}

/** The words on a link: what the connection is, not only that there is one. */
export function linkLabel(edge, byId) {
  if (edge.kind === 'explicit') return 'links to';
  if (edge.kind === 'membership') return 'part of';
  const theirs = new Set(byId.get(edge.to)?.tags || []);
  const shared = (byId.get(edge.from)?.tags || []).find((tag) => theirs.has(tag));
  return shared ? `#${shared}` : 'suggested';
}
