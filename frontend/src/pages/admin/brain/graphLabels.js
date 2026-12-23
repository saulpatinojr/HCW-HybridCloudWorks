// Which titles are written on the map, and how they break into lines.
// Everything here is in screen pixels: a title keeps its size at every zoom,
// so zooming in makes room for more of them.

const LINE_LENGTH = 22;
export const LABEL_GAP = 5;

/** A title in at most two lines, cut with an ellipsis when it is longer. */
export function labelLines(title) {
  const words = (title || '').trim().split(/\s+/).filter(Boolean);
  const lines = [''];
  for (const word of words) {
    const joined = `${lines.at(-1)} ${word}`.trim();
    if (joined.length <= LINE_LENGTH || !lines.at(-1)) lines[lines.length - 1] = joined;
    else lines.push(word);
  }
  const shown = lines.slice(0, 2);
  if (lines.length > 2) shown[1] = `${shown[1].replace(/[\s,.:;–-]+$/, '')}…`;
  return shown.map((line) =>
    line.length > LINE_LENGTH + 1 ? `${line.slice(0, LINE_LENGTH)}…` : line
  );
}

/** The item's own short heading when it has one, else its whole title. */
export function labelText(item) {
  const heading = item.properties?.heading;
  return (typeof heading === 'string' && heading.trim()) || item.title || 'Untitled note';
}

const overlaps = (a, b) =>
  a.left < b.right + 3 && a.right + 3 > b.left && a.top < b.bottom + 2 && a.bottom + 2 > b.top;

function priority({ id, type }, focusId, neighbors) {
  if (id === focusId) return 10000;
  const hub = type === 'topic' || type === 'project' ? 500 : 0;
  return hub + (neighbors.get(id)?.size || 0);
}

/**
 * The titles to write, as a Map from id to `{ lines, box }`. `nodes` carry
 * `x`, `y` and `r` in map units. The busiest items are placed first and a
 * title that would touch another title or another node is left out. With an
 * item selected, only it and its neighbours are named. `taken` are boxes in
 * screen pixels that something else is already written in.
 */
export function graphLabels(
  nodes,
  { focusId, neighbors, showAll, fontSize = 11, scale = 1, taken = [] }
) {
  const near = neighbors.get(focusId);
  const named = nodes.filter((node) =>
    focusId ? node.id === focusId || near?.has(node.id) : showAll
  );
  const discs = nodes
    // Faded nodes do not hold space from the titles of the selected ones.
    .filter((node) => !focusId || node.id === focusId || near?.has(node.id))
    .map((node) => ({
      id: node.id,
      left: (node.x - node.r) * scale,
      right: (node.x + node.r) * scale,
      top: (node.y - node.r) * scale,
      bottom: (node.y + node.r) * scale,
    }));
  const placed = [...taken];
  const labels = new Map();
  named.sort((a, b) => priority(b, focusId, neighbors) - priority(a, focusId, neighbors));
  for (const node of named) {
    const lines = labelLines(labelText(node));
    const width = Math.max(...lines.map((line) => line.length)) * fontSize * 0.56;
    const top = (node.y + node.r) * scale + LABEL_GAP;
    const box = {
      left: node.x * scale - width / 2,
      right: node.x * scale + width / 2,
      top,
      bottom: top + lines.length * fontSize * 1.25,
    };
    const blocked =
      placed.some((other) => overlaps(box, other)) ||
      discs.some((disc) => disc.id !== node.id && overlaps(box, disc));
    if (blocked && node.id !== focusId) continue;
    placed.push(box);
    labels.set(node.id, { lines, box });
  }
  return labels;
}
