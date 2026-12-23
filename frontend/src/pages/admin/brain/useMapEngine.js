import { useEffect, useMemo, useState } from 'react';
import { settleLayout } from './graphLayout';

/**
 * Holds every node still except the dragged one and those linked to it, so
 * the rest of the map does not swim while one node is moved. Returns the
 * release; nodes the owner placed earlier keep their place.
 */
function holdOthers(byId, neighbors, id) {
  const near = neighbors.get(id);
  const held = [...byId.values()].filter(
    (body) => body.id !== id && !near?.has(body.id) && body.fx === null
  );
  for (const body of held) {
    body.fx = body.x;
    body.fy = body.y;
    body.held = true;
  }
  return () => {
    for (const body of held) {
      body.fx = null;
      body.fy = null;
      body.held = false;
    }
  };
}

/**
 * Drives one settled layout: drags its nodes, wakes the physics while that
 * happens, and calls the connected painter for each step.
 */
export function createEngine({ byId, simulation }, neighbors, animate, onSettled) {
  let paint = () => {};
  let release = () => {};
  let dragged = null;
  // The others are let go only once everything is at rest; freed any sooner,
  // they would drift after the drop.
  simulation
    .on('tick', () => paint())
    .on('end', () => {
      release();
      onSettled();
    });
  const finish = () => {
    if (animate) return;
    paint();
    onSettled();
  };
  return {
    connect(next) {
      paint = next;
      paint();
      return () => {
        if (paint === next) paint = () => {};
      };
    },
    // The node stays where it is dropped until the layout is tidied.
    drag(id, point) {
      const body = byId.get(id);
      if (!body) return;
      if (animate && dragged !== id) {
        release();
        dragged = id;
        release = holdOthers(byId, neighbors, id);
        simulation.alphaTarget(0.08).restart();
      }
      body.fx = point.x;
      body.fy = point.y;
      // The next step of the physics moves and paints it, once per frame.
      if (animate) return;
      body.x = point.x;
      body.y = point.y;
      paint();
    },
    drop() {
      dragged = null;
      simulation.alphaTarget(0);
      finish();
    },
    tidy() {
      release();
      for (const body of byId.values()) {
        body.fx = null;
        body.fy = null;
      }
      simulation.alpha(0.7);
      if (animate) simulation.restart();
      else simulation.tick(200);
      finish();
    },
    stop() {
      simulation.stop();
      release();
    },
  };
}

/** Settles one layout after another, each starting where the last one ended. */
function createSettler() {
  let known;
  return (model, subjects) => {
    const layout = settleLayout(model, subjects, known);
    known = layout.byId;
    return layout;
  };
}

/**
 * The layout of everything loaded, and the engine that moves it. It depends
 * on every item and link loaded, never on a filter, so switching a filter
 * leaves every node where it was.
 */
export function useMapEngine(model, subjects, animate) {
  const [settled, setSettled] = useState(0);
  const [settle] = useState(createSettler);
  const layout = useMemo(() => settle(model, subjects), [settle, model, subjects]);
  const engine = useMemo(
    () => createEngine(layout, model.neighbors, animate, () => setSettled((count) => count + 1)),
    [layout, model.neighbors, animate]
  );
  useEffect(() => () => engine.stop(), [engine]);
  // `settled` counts the times the nodes came to rest after being moved.
  return { layout, engine, settled };
}
