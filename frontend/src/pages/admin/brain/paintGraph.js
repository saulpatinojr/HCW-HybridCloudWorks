import { subjectNamePlaces } from './graphLayout';

// Moves what React drew. A drag changes positions sixty times a second;
// writing them straight to the drawing, without a React render for each
// step, is what keeps the map smooth.

const ARROW = 9;
// From this zoom on, plain links carry their words too.
export const NEAR = 1.15;
// Screen pixels a link needs before there is room to write on it.
const ROOM_FOR_WORDS = 74;

// A move smaller than this, in map units, cannot be seen and is not written.
const VISIBLE_MOVE = 0.25;

/** The parts of the drawing that move, looked up once after each render. */
export function movingParts(svg) {
  const all = (name) =>
    [...svg.querySelectorAll(`[data-${name}]`)].map((element) => ({
      element,
      id: element.getAttribute(`data-${name}`),
    }));
  return {
    // Where each node was last written, so that still ones are left alone.
    written: new Map(),
    nodes: all('node'),
    areas: all('area'),
    subjects: all('subject'),
    links: [...svg.querySelectorAll('[data-from]')].map((element) => ({
      from: element.getAttribute('data-from'),
      to: element.getAttribute('data-to'),
      line: element.querySelector('[data-line]'),
      arrow: element.querySelector('[data-arrow]'),
      label: element.querySelector('[data-label]'),
      flow: element.querySelector('[data-flow]'),
    })),
  };
}

function paintLink({ line, arrow, label, flow }, a, b, scale) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.hypot(dx, dy) || 1;
  const [ux, uy] = [dx / length, dy / length];
  const angle = (Math.atan2(dy, dx) * 180) / Math.PI;
  // From the edge of one disc to the edge of the other.
  const start = { x: a.x + ux * (a.r + 3), y: a.y + uy * (a.r + 3) };
  const end = { x: b.x - ux * (b.r + 4), y: b.y - uy * (b.r + 4) };
  const tail = arrow ? ARROW - 1 : 0;
  line.setAttribute('x1', start.x);
  line.setAttribute('y1', start.y);
  line.setAttribute('x2', end.x - ux * tail);
  line.setAttribute('y2', end.y - uy * tail);
  arrow?.setAttribute('transform', `translate(${end.x},${end.y}) rotate(${angle})`);
  const shown = label && (scale >= NEAR || label.getAttribute('data-label') === 'active');
  const room = shown && (length - a.r - b.r) * scale >= ROOM_FOR_WORDS;
  const visibility = room ? 'visible' : 'hidden';
  if (label && label.getAttribute('visibility') !== visibility)
    label.setAttribute('visibility', visibility);
  if (room) {
    // Turned so the words are never upside down.
    const upright = Math.abs(angle) > 90 ? angle + 180 : angle;
    label.setAttribute(
      'transform',
      `translate(${(start.x + end.x) / 2},${(start.y + end.y) / 2}) rotate(${upright})`
    );
  }
  if (flow) {
    const back = flow.getAttribute('data-flow') === 'back';
    const from = back ? end : start;
    flow.setAttribute(
      'transform',
      `translate(${from.x},${from.y}) rotate(${back ? angle + 180 : angle})`
    );
    flow.style.setProperty('--flow-length', `${Math.max(length - a.r - b.r - 8, 0)}px`);
  }
}

/** The ids of the nodes that have moved since they were last written. */
function movedSince(written, bodies) {
  const moved = new Set();
  for (const [id, { x, y }] of bodies) {
    const last = written.get(id);
    if (last && Math.abs(last.x - x) < VISIBLE_MOVE && Math.abs(last.y - y) < VISIBLE_MOVE)
      continue;
    written.set(id, { x, y });
    moved.add(id);
  }
  return moved;
}

const moveTo = (element, { x, y }) => element.setAttribute('transform', `translate(${x},${y})`);

/** The tinted ground of each subject, and its name above it. */
function paintSubjects({ areas, subjects }, bodies, moved) {
  const placed = areas.filter(({ id }) => bodies.has(id));
  for (const { element, id } of placed.filter((area) => moved.has(area.id))) {
    element.setAttribute('cx', bodies.get(id).x);
    element.setAttribute('cy', bodies.get(id).y);
  }
  const places = subjectNamePlaces(placed.map(({ id }) => bodies.get(id)));
  for (const { element, id } of subjects) {
    if (places.has(id)) moveTo(element, places.get(id));
  }
}

/**
 * Writes the positions that changed. `bodies` is the layout's Map of id to
 * body; `scale` is the zoom.
 */
export function paintGraph(parts, bodies, scale = 1) {
  const moved = movedSince(parts.written, bodies);
  if (!moved.size) return;
  for (const { element, id } of parts.nodes) {
    if (moved.has(id)) moveTo(element, bodies.get(id));
  }
  const pulled = parts.links.filter(({ from, to }) => moved.has(from) || moved.has(to));
  for (const link of pulled) paintLink(link, bodies.get(link.from), bodies.get(link.to), scale);
  paintSubjects(parts, bodies, moved);
}
