import { describe, expect, it } from 'vitest';
import { cameraFor, settleLayout } from './graphLayout';
import { graphModel } from './graphModel';
import { subjectsOf } from './subjects';
const KINDS = ['explicit', 'membership', 'suggested'];
const nodes = Array.from({ length: 60 }, (_, i) => ({
  id: `n${i}`,
  type: 'note',
  title: `Note ${i}`,
  tags: [['docker', 'azure', 'terraform'][i % 3]],
}));
const edges = nodes.slice(3).map((n, i) => ({ from: n.id, to: `n${i % 3}`, kind: 'suggested' }));
const settle = (list, known) =>
  settleLayout(graphModel(list, edges, KINDS), subjectsOf(list), known);
const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) - a.r - b.r;

describe('the map layout', () => {
  it('is the same on every visit and leaves no node on top of another', () => {
    const { byId } = settle(nodes);
    const again = settle(nodes).byId;
    const bodies = [...byId.values()];
    for (const body of bodies) expect(again.get(body.id).x).toBe(body.x);
    for (const [i, a] of bodies.entries())
      for (const b of bodies.slice(i + 1)) expect(gap(a, b)).toBeGreaterThan(0);
  });
  it('keeps a node the owner placed where it is when more items load', () => {
    const first = settle(nodes.slice(0, 30)).byId;
    Object.assign(first.get('n4'), { x: 500, y: 400, fx: 500, fy: 400 });
    const body = settle(nodes, first).byId.get('n4');
    expect([body.x, body.y]).toEqual([500, 400]);
  });
});
describe('loading more of the map', () => {
  it('keeps what is on it about where it was', () => {
    const first = settle(nodes.slice(0, 40)).byId;
    const before = new Map([...first].map(([id, { x, y }]) => [id, { x, y }]));
    const next = settle(nodes, first).byId;
    const moves = [...before].map(([id, p]) =>
      Math.hypot(next.get(id).x - p.x, next.get(id).y - p.y)
    );
    // About two nodes' width, on a map several hundred units across.
    expect(moves.reduce((sum, move) => sum + move, 0) / moves.length).toBeLessThan(70);
  });
});
describe('the camera that fits the map', () => {
  const bodies = [
    { x: -200, y: -150, r: 15 },
    { x: 200, y: 150, r: 15 },
    { x: 200, y: -150, r: 15 },
  ];
  const size = { width: 800, height: 600 };
  const onScreen = (camera) =>
    bodies.map((b) => ({ x: b.x * camera.scale + camera.x, y: b.y * camera.scale + camera.y }));
  it('shows every node inside the canvas', () => {
    for (const { x, y } of onScreen(cameraFor(bodies, size))) {
      expect(x).toBeGreaterThan(0);
      expect(x).toBeLessThan(size.width);
      expect(y).toBeGreaterThan(0);
      expect(y).toBeLessThan(size.height);
    }
  });
  it('leaves no subject name under the panel', () => {
    // A name stands over the middle of its nodes, here straight above y -150.
    const panel = { right: 300, bottom: 200 };
    const { scale, x, y } = cameraFor(bodies, size, panel);
    const name = { x: (200 / 3) * scale + x, y: (-150 - 64) * scale + y };
    expect(name.x - 52 >= panel.right || name.y - 16 >= panel.bottom).toBe(true);
  });
  it('leaves no node under the panel, and still shows all when it cannot', () => {
    const panel = { right: 240, bottom: 220 };
    for (const { x, y } of onScreen(cameraFor(bodies, size, panel)))
      expect(x < panel.right && y < panel.bottom).toBe(false);
    const whole = { right: 800, bottom: 600 };
    expect(cameraFor(bodies, size, whole)).toEqual(cameraFor(bodies, size));
  });
});
