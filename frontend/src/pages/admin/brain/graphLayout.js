import { forceSimulation, forceLink, forceManyBody, forceCollide, forceX, forceY } from 'd3-force';

// Where everything on the map sits. The whole layout is worked out before
// the map is first drawn, in the map's own units (not screen pixels), so the
// map opens settled and a filter hides items without moving the others.

// The furthest out the map can be zoomed: far enough for a few thousand items.
export const FURTHEST = 0.05;
const SETTLE_TICKS = 160;
const RESETTLE_TICKS = 90;

/** A node grows with its connections; topics and projects read as hubs. */
export function nodeRadius(type, degree = 0) {
  const headStart = type === 'topic' || type === 'project' ? 4 : 0;
  return 13 + headStart + Math.min(degree, 14) * 0.6;
}

/** The middle of a subject's nodes that are already placed, if it has any. */
function middleOf(key, subjects, known) {
  const placed = [...known.values()].filter((body) => subjects.of.get(body.id) === key);
  if (!placed.length) return {};
  const mean = (axis) => placed.reduce((sum, body) => sum + body[axis], 0) / placed.length;
  return { x: mean('x'), y: mean('y') };
}

/**
 * A centre for each subject, far enough apart that their areas stay clear.
 * One extra, empty area is pinned at the top left, where the filter panel
 * lies over the canvas, so the subjects settle around it.
 */
function subjectCentres(subjects, known) {
  const areas = subjects.list.map(({ key, count }) => ({
    key,
    r: 40 * Math.sqrt(count) + 34,
    ...middleOf(key, subjects, known),
  }));
  // More items loaded: every subject stays where the owner last saw it, and
  // is only pushed as far as its neighbours have grown.
  if (known.size) {
    forceSimulation(areas)
      .force('collide', forceCollide((area) => area.r).strength(0.5))
      .stop()
      .tick(60);
    return new Map(areas.map((area) => [area.key, area]));
  }
  const ground = areas.reduce((sum, area) => sum + (2 * area.r) ** 2, 0);
  const side = Math.sqrt(ground * 1.25);
  const panel = { r: side * 0.24, fx: -side * 0.44, fy: -side * 0.4 };
  forceSimulation(areas.length > 2 ? [...areas, panel] : areas)
    .force('collide', forceCollide((area) => area.r).iterations(4))
    .force('x', forceX(0).strength(0.07))
    .force('y', forceY(0).strength(0.09))
    .stop()
    .tick(260);
  return new Map(areas.map((area) => [area.key, area]));
}

/**
 * Settles the layout. `known` holds the bodies of an earlier layout by id,
 * so loading more items extends the map instead of shuffling it. Returns the
 * bodies by id and the stopped simulation, which a drag wakes up.
 */
export function settleLayout({ nodes, links, neighbors }, subjects, known = new Map()) {
  const centres = subjectCentres(subjects, known);
  const bodies = nodes.map((node, index) => {
    const subject = subjects.of.get(node.id);
    const centre = centres.get(subject);
    const old = known.get(node.id);
    // A golden-angle spiral: spread evenly, and the same on every visit.
    const angle = index * 2.39996;
    const reach = 9 * Math.sqrt(index);
    return {
      id: node.id,
      subject,
      r: nodeRadius(node.type, neighbors.get(node.id)?.size),
      x: old ? old.x : centre.x + Math.cos(angle) * reach,
      y: old ? old.y : centre.y + Math.sin(angle) * reach,
      // Placed by the owner, and not just held still during a drag.
      fx: old?.held ? null : (old?.fx ?? null),
      fy: old?.held ? null : (old?.fy ?? null),
    };
  });
  const byId = new Map(bodies.map((body) => [body.id, body]));
  const together = (link) => link.source.subject === link.target.subject;
  const simulation = forceSimulation(bodies)
    .force(
      'links',
      forceLink(links.map((edge) => ({ kind: edge.kind, source: edge.from, target: edge.to })))
        .id((body) => body.id)
        .distance((link) => (together(link) ? 105 : 190))
        .strength((link) => {
          const authored = link.kind !== 'suggested';
          if (together(link)) return authored ? 0.3 : 0.06;
          return authored ? 0.05 : 0.004;
        })
    )
    .force('charge', forceManyBody().strength(-260).distanceMax(320))
    .force('collide', forceCollide((body) => body.r + 21).iterations(2))
    .force('x', forceX((body) => centres.get(body.subject).x).strength(0.13))
    .force('y', forceY((body) => centres.get(body.subject).y).strength(0.15))
    // Cools fully within the steps below, so the map opens at rest.
    .alphaDecay(0.042)
    .stop();
  // Already placed items need only make room, so they start cooler.
  if (known.size) simulation.alpha(0.2);
  simulation.tick(known.size ? RESETTLE_TICKS : SETTLE_TICKS);
  return { byId, simulation };
}

/** How far above its topmost node a subject's name stands. */
const NAME_RISE = 64;

/** Where each subject's name goes: over the middle of its nodes, by subject. */
export function subjectNamePlaces(bodies) {
  const groups = new Map();
  for (const { subject, x, y } of bodies) {
    const group = groups.get(subject);
    if (group) {
      group.sum += x;
      group.count += 1;
      group.top = Math.min(group.top, y);
    } else groups.set(subject, { sum: x, count: 1, top: y });
  }
  return new Map(
    [...groups].map(([subject, { sum, count, top }]) => [
      subject,
      { x: sum / count, y: top - NAME_RISE },
    ])
  );
}

/** The box around some bodies, or null when there are none. */
export function boundsOf(bodies) {
  if (!bodies.length) return null;
  return {
    left: Math.min(...bodies.map((b) => b.x - b.r)),
    right: Math.max(...bodies.map((b) => b.x + b.r)),
    top: Math.min(...bodies.map((b) => b.y - b.r)),
    bottom: Math.max(...bodies.map((b) => b.y + b.r)),
  };
}

// How a tight map is moved clear of the panel: smaller steps of zoom first,
// and at each one a few places across the room that is left.
const SHRINKS = [1, 0.94, 0.88, 0.82, 0.76, 0.7];
const PLACES = [0.5, 0.75, 1, 0.25, 0];
// Half the width a subject's name takes on screen, near enough.
const HALF_NAME = 52;

/**
 * The camera that shows every one of these bodies in a canvas of this size.
 * `panel` is what covers the canvas's top left corner, as the pixels it
 * reaches right and down; the closest view that leaves no node or subject name under it wins.
 */
export function cameraFor(bodies, { width, height }, panel = { right: 0, bottom: 0 }) {
  const pad = Math.min(44, width * 0.08);
  const bounds = boundsOf(bodies);
  const wide = Math.max(bounds.right - bounds.left, 1);
  const tall = Math.max(bounds.bottom - bounds.top, 1);
  const closest = Math.min(1.5, (width - pad * 2) / wide, (height - pad * 2) / tall);
  const cameraAt = (scale, across, down) => ({
    scale,
    x: pad + (width - pad * 2 - wide * scale) * across - bounds.left * scale,
    y: pad + (height - pad * 2 - tall * scale) * down - bounds.top * scale,
  });
  const names = [...subjectNamePlaces(bodies).values()];
  const covered = (left, top) => left < panel.right && top < panel.bottom;
  const clear = ({ scale, x, y }) =>
    !bodies.some((b) => covered((b.x - b.r) * scale + x, (b.y - b.r) * scale + y)) &&
    !names.some((n) => covered(n.x * scale + x - HALF_NAME, n.y * scale + y - 16));
  for (const shrink of SHRINKS)
    for (const down of PLACES)
      for (const across of PLACES) {
        const camera = cameraAt(Math.max(closest * shrink, FURTHEST), across, down);
        if (clear(camera)) return camera;
      }
  return cameraAt(Math.max(closest, FURTHEST), 0.5, 0.5);
}
