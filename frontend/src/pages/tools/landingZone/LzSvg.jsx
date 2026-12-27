/**
 * The build as a picture, the SVG alone (#668, #670): the plan `planOf`
 * makes of the tree, drawn as inline SVG with nothing that is not a function of the
 * layout and the focused component, so the pre-rendered SVG and the hydrated
 * one agree byte for byte: no viewport measurement, no random ids, no clock.
 *
 * Two callers. The page's diagram card (LzDiagram.jsx) wraps it in zoom and
 * pan and makes every box a button that focuses its component in the teaches
 * panel. The article embed (components/content/LandingZoneCard.jsx) draws it
 * read-only: `interactive={false}` leaves the boxes as plain groups with no
 * role, no tab stop and no handler, because a card in an article has no
 * teaches panel to focus. Colours are Tailwind `fill-*` and `stroke-*`
 * classes with dark variants, from styles.js, never inline.
 */
import React from 'react';
import { LINE, planOf } from '@/lib/landingZone/plan';
import {
  FIREWALL_TEXT_CLASS,
  KINDS,
  KIND_LABEL,
  NODE_CLASS,
  NODE_TEXT_CLASS,
  PEERING_EDGE_CLASS,
  SPOKE_CLASS,
} from './styles';

/** Diagram node id → the catalogue component it stands for, for the fixed ids. */
const NODE_COMPONENT = Object.freeze({
  policy: 'policy',
  'sub:management': 'management',
  hub: 'connectivity-hub',
  dns: 'connectivity-hub',
  firewall: 'firewall',
  'spoke:identity': 'identity',
});

/** The same for the ids that carry a suffix: every management group, and numbered spokes. */
const NODE_PREFIX_COMPONENT = Object.freeze([
  ['mg:', 'management-groups'],
  ['spoke:corp', 'corp'],
  ['spoke:online', 'online'],
]);

/** The catalogue component a diagram node stands for, or null. */
export function componentForNode(nodeId) {
  if (NODE_COMPONENT[nodeId]) return NODE_COMPONENT[nodeId];
  const match = NODE_PREFIX_COMPONENT.find(([prefix]) => nodeId.startsWith(prefix));
  return match ? match[1] : null;
}

/** One sentence for the SVG's title: what is in the picture. */
export function describeLayout(layout) {
  const counts = new Map();
  for (const n of layout.nodes) counts.set(n.kind, (counts.get(n.kind) ?? 0) + 1);
  const parts = KINDS.filter((kind) => counts.has(kind)).map((kind) => {
    const count = counts.get(kind);
    const label = KIND_LABEL[kind].toLowerCase();
    return count === 1 ? `1 ${label}` : `${count} ${label}s`;
  });
  return `Landing zone diagram: ${parts.join(', ')}.`;
}

/** The attributes that make a box a button; none when the SVG is read-only. */
function nodeInteraction({ interactive, focused, onActivate }) {
  if (!interactive) return { className: 'outline-none' };
  return {
    role: 'button',
    tabIndex: 0,
    'aria-pressed': focused,
    className: 'cursor-pointer outline-none focus-visible:opacity-80',
    onClick: onActivate,
    onKeyDown: (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        onActivate();
      }
    },
  };
}

/** The fill of one box: a spoke's by the team it belongs to, anything else's by its kind. */
function fillOf(box) {
  if (box.kind === 'spoke') {
    const team = /^spoke:([a-z]+)/.exec(box.id)?.[1];
    return SPOKE_CLASS[team] ?? NODE_CLASS.spoke;
  }
  if (box.id === 'mg:platform' || box.id === 'mg:landingzones')
    return 'fill-low stroke-transparent';
  return NODE_CLASS[box.kind];
}

/** An area's name at its top left; a box's one or two lines in its middle. */
function BoxLabel({ box }) {
  const fill = box.kind === 'firewall' ? FIREWALL_TEXT_CLASS : NODE_TEXT_CLASS;
  if (box.area) {
    return (
      <text fontSize={13} className={fill}>
        {box.lines.map((line, i) => (
          <tspan
            key={line}
            x={box.titleX}
            y={box.y + 21 + i * LINE}
            fontWeight={i === 0 ? 600 : 400}
          >
            {line}
          </tspan>
        ))}
      </text>
    );
  }
  const first = box.y + box.h / 2 - ((box.lines.length - 1) * LINE) / 2 + 4.5;
  return (
    <text textAnchor="middle" fontSize={13} className={fill}>
      {box.lines.map((line, i) => (
        <tspan
          key={line}
          x={box.x + box.w / 2}
          y={first + i * LINE}
          fontWeight={i === 0 ? 600 : 400}
        >
          {line}
        </tspan>
      ))}
    </text>
  );
}

/**
 * @param {object} props
 * @param {ReturnType<typeof import('@/lib/landingZone').layoutDiagram>} props.layout
 * @param {string|null} [props.focusedId]  the component drawn with a heavier border
 * @param {(componentId: string) => void} [props.onFocus]
 * @param {boolean} [props.interactive=true]  false draws plain boxes: no role, no tab stop
 * @param {string} [props.titleId]  the id of the `<title>` the SVG is labelled by; an
 *   article with two embeds passes each its own
 */
export function LzSvg({
  layout,
  focusedId = null,
  onFocus,
  interactive = true,
  titleId = 'lz-diagram-title',
}) {
  const plan = planOf(layout);

  const activate = (nodeId) => {
    const componentId = componentForNode(nodeId);
    if (componentId && onFocus) onFocus(componentId);
  };

  const drawBox = (box) => {
    const componentId = componentForNode(box.id);
    // Every management group stands for one component, so only the outermost
    // one is marked when that component is the one being read about.
    const focused =
      componentId !== null &&
      componentId === focusedId &&
      (box.kind !== 'management-group' || box.id === 'mg:alz');
    return (
      <g
        key={box.id}
        aria-label={box.label}
        data-node={box.id}
        data-kind={box.kind}
        {...nodeInteraction({
          interactive,
          focused: componentId !== null && componentId === focusedId,
          onActivate: () => activate(box.id),
        })}
      >
        <title>{box.label}</title>
        <rect
          x={box.x}
          y={box.y}
          width={box.w}
          height={box.h}
          rx={box.area ? 16 : 10}
          className={fillOf(box)}
        />
        {focused ? (
          <rect
            x={box.x + 1}
            y={box.y + 1}
            width={box.w - 2}
            height={box.h - 2}
            rx={box.area ? 15 : 9}
            fill="none"
            strokeWidth={2}
            className="stroke-ink"
          />
        ) : null}
        <BoxLabel box={box} />
      </g>
    );
  };

  return (
    <svg
      viewBox={`-2 -2 ${plan.width + 4} ${plan.height + 4}`}
      width="100%"
      className="block h-auto w-full"
      aria-labelledby={titleId}
      data-testid="lz-diagram"
      data-interactive={interactive ? 'true' : 'false'}
    >
      <title id={titleId}>{describeLayout(layout)}</title>
      <g data-nodes="areas">
        {plan.boxes.filter((b) => b.kind === 'management-group').map(drawBox)}
      </g>
      <g data-edges="peering">
        {plan.joints.map((joint) => (
          <path
            key={`${joint.from}~${joint.to}`}
            d={joint.d}
            fill="none"
            strokeWidth={1.5}
            className={PEERING_EDGE_CLASS}
          />
        ))}
      </g>
      <g data-nodes="parts">
        {plan.boxes.filter((b) => b.kind !== 'management-group').map(drawBox)}
      </g>
    </svg>
  );
}
