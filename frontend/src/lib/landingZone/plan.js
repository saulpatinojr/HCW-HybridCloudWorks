/**
 * The build as a plan (2027 look): the same tree `layoutDiagram` returns,
 * drawn as boxes inside boxes instead of a wide row of small ones. A
 * management group is an area, what it holds sits inside it, and every spoke
 * is joined to the hub by a line. The picture keeps one width whatever the
 * build holds and only grows taller, so its words stay readable on a phone.
 *
 * Pure, like the tree: no viewport, no clock, no randomness, so the
 * pre-rendered SVG and the hydrated one agree byte for byte.
 */

export const PLAN_WIDTH = 560;

const PAD = 12;
const GAP = 8;
const TITLE = 32;
const LEAF = 48;
const INDENT = 24;
const CHAR = 7.2;
/** From one line of words to the next. */
export const LINE = 17;

/** How wide each platform area is, against its neighbours. */
const WEIGHT = { 'mg:connectivity': 1.3 };

const CIDR = /^(.*) (\d+\.\d+\.\d+\.\d+\/\d+)$/;

/** A label as the lines that fit a box: an address range always gets its own. */
export function labelLines(label, width) {
  const range = CIDR.exec(label);
  if (range) return [range[1], range[2]];
  const limit = Math.max(8, Math.floor((width - 16) / CHAR));
  const lines = [''];
  for (const word of label.split(' ')) {
    const line = lines[lines.length - 1];
    if (line && line.length + word.length + 1 > limit) lines.push(word);
    else lines[lines.length - 1] = line ? `${line} ${word}` : word;
  }
  return lines.length > 2 ? [lines[0], lines.slice(1).join(' ')] : lines;
}

/** The tree again, from the flat nodes and their `contains` edges. */
function treeOf(layout) {
  const byId = new Map(layout.nodes.map((n) => [n.id, { ...n, children: [] }]));
  for (const edge of layout.edges) {
    if (edge.kind === 'contains') byId.get(edge.from).children.push(byId.get(edge.to));
  }
  return byId.get(layout.nodes[0].id);
}

const isArea = (n) => n.kind === 'management-group' || n.children.length > 0;
const sideBySide = (n) => n.id === 'mg:platform' || n.id === 'mg:landingzones';

/** Areas in a row take their share of the width; anything else takes all of it. */
function childWidths(n, inner) {
  if (!sideBySide(n)) return n.children.map(() => inner);
  const weights = n.children.map((c) => WEIGHT[c.id] ?? 1);
  const total = weights.reduce((sum, w) => sum + w, 0);
  const free = inner - GAP * (n.children.length - 1);
  return weights.map((w) => Math.floor((free * w) / total));
}

/** The policy baseline applies to the whole tree, so it sits in its area's own title line. */
function placeTag(tag, box, boxes) {
  const w = Math.min(box.w / 2, tag.label.length * CHAR + 32);
  const x = box.x + box.w - PAD - w;
  boxes.push({ ...tag, x, y: box.y + GAP, w, h: 28, area: false, lines: [tag.label] });
}

/** Areas beside each other, all as tall as the tallest. Returns where they end. */
function placeRow(held, [x, y], widths, boxes) {
  let cursor = x;
  const row = held.map((child, i) => {
    const start = boxes.length;
    const h = place(child, cursor, y, widths[i], boxes);
    cursor += widths[i] + GAP;
    return { box: boxes[start], h };
  });
  const tallest = Math.max(...row.map((r) => r.h), 0);
  for (const { box: area } of row) area.h = tallest;
  return y + tallest;
}

/** What an area holds, one under the other. Returns where they end. */
function placeColumn(held, [x, y], widths, gap, boxes) {
  let bottom = y;
  held.forEach((child, i) => {
    if (i) bottom += gap;
    bottom += place(child, x, bottom, widths[i], boxes);
  });
  return bottom;
}

/** Places an area and all it holds, and returns the height it takes. */
function placeArea(n, x, y, width, boxes) {
  const lines = n.kind === 'management-group' ? [n.label] : labelLines(n.label, width);
  const left = n.children.some((c) => c.kind === 'spoke') ? INDENT : PAD;
  const box = { ...n, x, y, w: width, h: 0, area: true, lines, titleX: x + left };
  boxes.push(box);

  const tag = n.children.find((c) => c.kind === 'policy');
  if (tag) placeTag(tag, box, boxes);
  const held = n.children.filter((c) => c !== tag);
  // Room for a tag, and for the line that joins the hub to the spokes.
  const room = tag || n.id === 'mg:landingzones' ? GAP : 0;
  const top = y + TITLE + (lines.length - 1) * LINE + room;
  const widths = childWidths({ ...n, children: held }, width - left - PAD);
  const at = [x + left, top];
  const bottom = sideBySide(n)
    ? placeRow(held, at, widths, boxes)
    : placeColumn(held, at, widths, n.id === 'mg:alz' ? PAD : GAP, boxes);
  box.h = bottom - y + (held.length ? PAD : GAP);
  return box.h;
}

/** Places `n` at (x, y), `width` wide, and returns the height it takes. */
function place(n, x, y, width, boxes) {
  if (isArea(n)) return placeArea(n, x, y, width, boxes);
  boxes.push({ ...n, x, y, w: width, h: LEAF, area: false, lines: labelLines(n.label, width) });
  return LEAF;
}

/** The line from the hub to one spoke: sideways to a neighbour, or down and along. */
function joint(hub, spoke, zones) {
  const middle = spoke.y + spoke.h / 2;
  if (!zones || spoke.y < zones.y) return `M ${hub.x + hub.w} ${middle} H ${spoke.x}`;
  return `M ${hub.x + hub.w / 2} ${hub.y + hub.h} V ${zones.y + TITLE} H ${spoke.x - PAD} V ${middle} H ${spoke.x}`;
}

/**
 * @param {ReturnType<typeof import('./diagram').layoutDiagram>} layout
 * @returns {{ width: number, height: number,
 *   boxes: Array<{ id: string, kind: string, label: string, lines: string[], area: boolean, titleX?: number,
 *     x: number, y: number, w: number, h: number }>,
 *   joints: Array<{ from: string, to: string, d: string }> }}
 */
export function planOf(layout) {
  if (layout.nodes.length === 0) return { width: 0, height: 0, boxes: [], joints: [] };
  const boxes = [];
  const height = place(treeOf(layout), 0, 0, PLAN_WIDTH, boxes);
  const byId = new Map(boxes.map((b) => [b.id, b]));
  const joints = layout.edges
    .filter((e) => e.kind === 'peering')
    .map((e) => ({
      from: e.from,
      to: e.to,
      d: joint(byId.get(e.from), byId.get(e.to), byId.get('mg:landingzones')),
    }));
  return { width: PLAN_WIDTH, height, boxes, joints };
}
