import { describe, expect, it } from 'vitest';
import { DEFAULT_STATE, addComponent, layoutDiagram, setOption } from '.';
import { PLAN_WIDTH, labelLines, planOf } from './plan';

const inside = (inner, outer) =>
  inner.x >= outer.x &&
  inner.y >= outer.y &&
  inner.x + inner.w <= outer.x + outer.w &&
  inner.y + inner.h <= outer.y + outer.h;

const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

const BUILDS = [
  ['the default build', DEFAULT_STATE],
  ['only the management groups', { selected: ['management-groups'], options: {} }],
  ['many landing zones', setOption(setOption(DEFAULT_STATE, 'corpCount', 4), 'onlineCount', 3)],
  ['no landing zones', addComponent({ selected: [], options: {} }, 'firewall')],
  ['the AWS words', { ...DEFAULT_STATE, cloud: 'aws' }],
];

describe('the plan', () => {
  it.each(BUILDS)(
    'draws every node once, inside its parent, touching no neighbour: %s',
    (_, state) => {
      const layout = layoutDiagram(state);
      const plan = planOf(layout);
      expect(plan.boxes.map((b) => b.id).sort()).toEqual(layout.nodes.map((n) => n.id).sort());
      expect(plan.width).toBe(PLAN_WIDTH);

      const byId = new Map(plan.boxes.map((b) => [b.id, b]));
      const parentOf = new Map();
      for (const edge of layout.edges.filter((e) => e.kind === 'contains')) {
        parentOf.set(edge.to, edge.from);
        expect(inside(byId.get(edge.to), byId.get(edge.from)), `${edge.to} in ${edge.from}`).toBe(
          true
        );
      }
      for (const a of plan.boxes) {
        for (const b of plan.boxes) {
          if (a.id < b.id && parentOf.get(a.id) === parentOf.get(b.id)) {
            expect(overlap(a, b), `${a.id} over ${b.id}`).toBe(false);
          }
        }
      }
    }
  );

  it('joins every spoke to the hub', () => {
    const layout = layoutDiagram(DEFAULT_STATE);
    const spokes = layout.nodes.filter((n) => n.kind === 'spoke').map((n) => n.id);
    expect(
      planOf(layout)
        .joints.map((j) => j.to)
        .sort()
    ).toEqual(spokes.sort());
  });

  it('is empty for an empty build', () => {
    expect(planOf(layoutDiagram({ selected: [], options: {} })).boxes).toEqual([]);
  });

  it('gives an address range its own line and never writes a third', () => {
    expect(labelLines('Hub VNet 10.0.0.0/16', 400)).toEqual(['Hub VNet', '10.0.0.0/16']);
    expect(labelLines('Log Analytics + Automation', 130)).toHaveLength(2);
    expect(labelLines('one two three four five six', 40)).toHaveLength(2);
  });
});
