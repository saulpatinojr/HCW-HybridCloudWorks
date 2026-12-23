import { afterEach, describe, expect, it, vi } from 'vitest';
import { settleLayout } from './graphLayout';
import { graphModel } from './graphModel';
import { subjectsOf } from './subjects';
import { createEngine } from './useMapEngine';

const nodes = Array.from({ length: 12 }, (_, i) => ({
  id: `n${i}`,
  type: 'note',
  tags: ['azure'],
}));
const model = graphModel(nodes, [{ from: 'n0', to: 'n1', kind: 'explicit' }], ['explicit']);

function start(animate) {
  const layout = settleLayout(model, subjectsOf(nodes));
  const settled = vi.fn();
  const engine = createEngine(layout, model.neighbors, animate, settled);
  const places = () => new Map([...layout.byId].map(([id, { x, y }]) => [id, { x, y }]));
  return { ...layout, engine, settled, places };
}

describe('dragging a node on the map', () => {
  let map;
  afterEach(() => map.engine.stop());

  it('moves it and what it links to, and holds everything else still', () => {
    map = start(true);
    const before = map.places();
    map.engine.drag('n0', { x: 400, y: 300 });
    map.simulation.stop().tick(20);
    const after = map.places();
    expect(after.get('n0')).toEqual({ x: 400, y: 300 });
    expect(after.get('n1')).not.toEqual(before.get('n1'));
    for (let i = 2; i < 12; i += 1) expect(after.get(`n${i}`)).toEqual(before.get(`n${i}`));
  });

  it('keeps it where it was dropped, moves nothing else, then frees the others', async () => {
    map = start(true);
    const before = map.places();
    map.engine.drag('n0', { x: 400, y: 300 });
    map.engine.drop();
    await vi.waitFor(() => expect(map.settled).toHaveBeenCalled(), { timeout: 4000 });
    for (let i = 2; i < 12; i += 1) expect(map.places().get(`n${i}`)).toEqual(before.get(`n${i}`));
    const placed = [...map.byId.values()].filter((body) => body.fx !== null);
    expect(placed.map((body) => body.id)).toEqual(['n0']);
  });

  it('does not take a node held during a drag for one the owner placed', () => {
    map = start(true);
    map.engine.drag('n0', { x: 400, y: 300 });
    const next = settleLayout(model, subjectsOf(nodes), map.byId).byId;
    expect([...next.values()].filter((b) => b.fx !== null).map((b) => b.id)).toEqual(['n0']);
  });

  it('moves only the dragged node when motion is reduced, and paints each step', () => {
    map = start(false);
    const paint = vi.fn();
    map.engine.connect(paint);
    const before = map.places();
    map.engine.drag('n0', { x: 400, y: 300 });
    expect(paint).toHaveBeenCalledTimes(2);
    expect(map.places()).toEqual(before.set('n0', { x: 400, y: 300 }));
    map.engine.drop();
    expect(map.settled).toHaveBeenCalledTimes(1);
  });
});
