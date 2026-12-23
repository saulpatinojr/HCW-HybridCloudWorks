import React, {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { TransformWrapper, TransformComponent } from 'react-zoom-pan-pinch';
import { ZoomIn, ZoomOut, Focus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FURTHEST, cameraFor, subjectNamePlaces } from './graphLayout';
import { graphLabels } from './graphLabels';
import { NEAR, movingParts, paintGraph } from './paintGraph';
import { GraphLink, GraphNode, SubjectAreas, SubjectNames } from './GraphParts';
import { OTHER, linkLabel } from './subjects';

const MOVE_MS = 260;
const ZOOM_STEP = 0.5;

// Either key, given as a function: the library reads a list as "all of these
// held together", which is why Ctrl + scroll used to do nothing.
const ZOOM_KEYS = (pressed) => pressed.includes('Control') || pressed.includes('Meta');

/**
 * Pointer and keyboard handling shared by every node: a press without
 * movement (or Enter or Space) selects the node; a press that moves more
 * than 4 pixels drags it.
 */
function useNodeHandlers(engine, onFocus) {
  const gesture = useRef(null);
  return useMemo(() => {
    const idOf = (event) => event.currentTarget.getAttribute('data-node');
    return {
      onMouseDown: (event) => event.stopPropagation(),
      onTouchStart: (event) => event.stopPropagation(),
      onKeyDown: (event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        onFocus(idOf(event));
      },
      onClick: (event) => {
        // A click with no press before it (detail 0) comes from a screen reader
        // or voice control, and has nothing to do with an earlier drag.
        if (event.detail === 0 || !gesture.current?.moved) onFocus(idOf(event));
      },
      onPointerDown: (event) => {
        event.stopPropagation();
        // One node at a time: a second finger does not start another drag.
        if (!event.isPrimary) return;
        gesture.current = {
          id: event.pointerId,
          x: event.clientX,
          y: event.clientY,
          moved: false,
          // Asked for once: the camera is still during a drag, and asking on
          // every move would make the browser lay the page out each time.
          toMap: event.currentTarget.ownerSVGElement?.getScreenCTM?.()?.inverse(),
        };
        event.currentTarget.setPointerCapture(event.pointerId);
      },
      onPointerMove: (event) => {
        const start = gesture.current;
        if (start?.id !== event.pointerId) return;
        if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
        if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > 4) start.moved = true;
        if (!start.moved || !start.toMap) return;
        const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(start.toMap);
        engine.drag(idOf(event), point);
      },
      onPointerUp: (event) => {
        if (gesture.current?.id !== event.pointerId) return;
        if (gesture.current.moved) engine.drop();
        event.currentTarget.releasePointerCapture(event.pointerId);
      },
      onPointerCancel: (event) => {
        if (gesture.current?.id !== event.pointerId) return;
        gesture.current = null;
        engine.drop();
      },
    };
  }, [engine, onFocus]);
}

function useCanvasSize() {
  const canvasRef = useRef(null);
  const [size, setSize] = useState(null);
  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    const measure = () => {
      const { width, height } = canvas.getBoundingClientRect();
      // A test page has no layout; a plausible size keeps the maths finite.
      const next = { width: Math.round(width) || 720, height: Math.round(height) || 560 };
      setSize((old) => (old?.width === next.width && old.height === next.height ? old : next));
    };
    measure();
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
    observer?.observe(canvas);
    return () => observer?.disconnect();
  }, []);
  return { canvasRef, size };
}

/** How far the filter panel reaches over the canvas, right and down. */
function coveredCorner(svg) {
  const canvas = svg.closest('[data-map-canvas]').getBoundingClientRect();
  const panel = document.querySelector('[data-map-filters]')?.getBoundingClientRect();
  if (!panel || panel.bottom <= canvas.top) return undefined;
  return { right: panel.right - canvas.left + 8, bottom: panel.bottom - canvas.top + 8 };
}

/**
 * The camera. Moving it touches no React state: the library moves the
 * drawing, and one CSS variable keeps the text at its size. `scale` is state
 * and catches up when a zoom comes to rest, to choose the titles again.
 */
function useCamera(svgRef, size, layout, glide) {
  const api = useRef(null);
  const timer = useRef(null);
  const [scale, setScale] = useState(1);
  const onTransform = useCallback(
    (_, state) => {
      const svg = svgRef.current;
      if (!svg) return;
      svg.style.setProperty('--map-inverse', 1 / state.scale);
      svg.toggleAttribute('data-near', state.scale >= NEAR);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setScale(state.scale), 120);
    },
    [svgRef]
  );
  useEffect(() => () => clearTimeout(timer.current), []);
  const fit = useCallback(
    (ids, duration = glide) => {
      const bodies = ids.map((id) => layout.byId.get(id)).filter(Boolean);
      if (!bodies.length || !size || !api.current) return;
      const camera = cameraFor(bodies, size, coveredCorner(svgRef.current));
      api.current.setTransform(camera.x, camera.y, camera.scale, duration);
    },
    [layout, size, svgRef, glide]
  );
  // Brings a node to the middle, no further out than the owner already is.
  const show = useCallback(
    (id) => {
      const body = layout.byId.get(id);
      if (!body || !size || !api.current) return;
      const zoom = Math.max(api.current.state?.scale || 1, 0.9);
      api.current.setTransform(
        size.width / 2 - body.x * zoom,
        size.height / 2 - body.y * zoom,
        zoom,
        glide
      );
    },
    [layout, size, glide]
  );
  return { cameraRef: api, scale, onTransform, fit, show };
}

function MapTools({ api, onFit, glide, theme }) {
  const tools = [
    ['Zoom in', ZoomIn, () => api.current?.zoomIn(ZOOM_STEP, glide)],
    ['Zoom out', ZoomOut, () => api.current?.zoomOut(ZOOM_STEP, glide)],
    ['Fit graph', Focus, onFit],
  ];
  return (
    <div
      className="absolute bottom-3 right-3 z-10 flex flex-col rounded-md border"
      style={{ background: theme.glow, borderColor: theme.border, color: theme.text }}
    >
      {tools.map(([label, Icon, action]) => (
        <Button
          key={label}
          size="icon"
          variant="ghost"
          className="text-inherit hover:bg-current/10 hover:text-inherit"
          aria-label={label}
          title={label}
          onClick={action}
        >
          <Icon className="h-4 w-4" />
        </Button>
      ))}
    </div>
  );
}

const linkState = (edge, focusId) => {
  if (!focusId) return 'plain';
  return edge.from === focusId || edge.to === focusId ? 'active' : 'faded';
};

const nodeState = (id, focusId, neighbors) => {
  if (!focusId) return 'plain';
  if (id === focusId) return 'active';
  return neighbors.get(focusId)?.has(id) ? 'near' : 'faded';
};

/** The titles that fit under their nodes without covering each other. */
function useTitles({
  graph,
  layout,
  settled,
  focusId,
  neighbors,
  showAll,
  fontSize,
  scale,
  bySubject,
}) {
  return useMemo(() => {
    // Read again each time the nodes come to rest after being moved.
    void settled;
    const placed = graph.nodes.map((node) => {
      const { x, y, r, subject } = layout.byId.get(node.id);
      return { ...node, x, y, r, subject };
    });
    const names = bySubject && !focusId ? subjectNamePlaces(placed) : new Map();
    names.delete(OTHER);
    return graphLabels(placed, {
      focusId,
      neighbors,
      showAll,
      fontSize,
      scale,
      taken: [...names].map(([subject, { x, y }]) => {
        // The name and its count, at the size SubjectNames writes them.
        const half = (subject.length + 1) * 4;
        return {
          left: x * scale - half,
          right: x * scale + half,
          top: y * scale - 14,
          bottom: y * scale + 4,
        };
      }),
    });
  }, [graph, layout, settled, focusId, neighbors, showAll, fontSize, scale, bySubject]);
}

/**
 * The drawing. `layout` and `engine` come from useMapEngine; `graph` is what
 * the filters leave visible; `ref` offers `show(id)` to bring a node to the
 * middle. Positions are never in React's hands: see paintGraph.js.
 */
export default function GraphCanvas({
  ref,
  graph,
  model,
  layout,
  engine,
  settled,
  subjects,
  focusId,
  onFocus,
  labels,
  appearance,
  theme,
  fillFor,
  wheelZooms,
  animate,
  className,
}) {
  const svgRef = useRef(null);
  const { canvasRef, size } = useCanvasSize();
  // With reduced motion the camera jumps instead of gliding.
  const glide = animate ? MOVE_MS : 0;
  const { cameraRef, scale, onTransform, fit, show } = useCamera(svgRef, size, layout, glide);
  const handlers = useNodeHandlers(engine, onFocus);
  useImperativeHandle(ref, () => ({ show }), [show]);

  // After every React render: find the parts again and put them in place.
  useLayoutEffect(() => {
    const parts = movingParts(svgRef.current);
    return engine.connect(() => paintGraph(parts, layout.byId, scale));
  });

  // Fit when the canvas or the set of visible items changes, and only then.
  const visibleKey = graph.nodes.map((node) => node.id).join('\n');
  const fitted = useRef(false);
  useEffect(() => {
    if (!size || !visibleKey) return;
    fit(visibleKey.split('\n'), fitted.current ? glide : 0);
    fitted.current = true;
  }, [fit, glide, size, visibleKey]);

  const bySubject = appearance.colourBy === 'subject';
  const titles = useTitles({
    graph,
    layout,
    settled,
    focusId,
    neighbors: model.neighbors,
    showAll: labels,
    fontSize: appearance.fontSize,
    scale,
    bySubject,
  });

  const focused = model.byId.get(focusId);
  const focusFill = focused && fillFor(focused);
  return (
    <div
      ref={canvasRef}
      data-map-canvas=""
      className={`relative ${className}`}
      role="region"
      aria-label="Knowledge canvas"
    >
      <TransformWrapper
        ref={cameraRef}
        minScale={FURTHEST}
        maxScale={5}
        limitToBounds={false}
        wheel={{ activationKeys: wheelZooms ? [] : ZOOM_KEYS }}
        doubleClick={{ disabled: true }}
        panning={{ excluded: ['brain-node'], velocityDisabled: true }}
        onTransform={onTransform}
      >
        <TransformComponent
          wrapperStyle={{ width: '100%', height: '100%', cursor: 'grab' }}
          contentStyle={{ width: '100%', height: '100%' }}
        >
          <svg
            ref={svgRef}
            className="brain-map h-full w-full overflow-visible"
            role="group"
            aria-label="Interactive knowledge graph"
          >
            {bySubject && (
              <SubjectAreas
                subjects={subjects}
                nodes={graph.nodes}
                theme={theme}
                faded={Boolean(focusId)}
              />
            )}
            <g>
              {graph.links.map((edge) => (
                <GraphLink
                  key={`${edge.from}/${edge.to}/${edge.kind}`}
                  edge={edge}
                  state={linkState(edge, focusId)}
                  label={linkLabel(edge, model.byId)}
                  fill={focusFill}
                  back={edge.kind === 'suggested' && edge.to === focusId}
                  theme={theme}
                />
              ))}
            </g>
            {bySubject && (
              <SubjectNames
                subjects={subjects}
                nodes={graph.nodes}
                theme={theme}
                faded={Boolean(focusId)}
              />
            )}
            {graph.nodes.map((node) => (
              <GraphNode
                key={node.id}
                node={node}
                radius={layout.byId.get(node.id).r}
                fill={fillFor(node)}
                state={nodeState(node.id, focusId, model.neighbors)}
                lines={titles.get(node.id)?.lines}
                fontSize={appearance.fontSize}
                theme={theme}
                handlers={handlers}
              />
            ))}
          </svg>
        </TransformComponent>
      </TransformWrapper>
      <MapTools
        api={cameraRef}
        glide={glide}
        onFit={() => fit(graph.nodes.map((node) => node.id))}
        theme={theme}
      />
      {!graph.nodes.length && (
        <div
          className="pointer-events-none absolute inset-0 flex items-center justify-center p-8 text-center"
          style={{ color: theme.muted }}
        >
          No items match these filters. Clear your search or show more relationships.
        </div>
      )}
    </div>
  );
}
