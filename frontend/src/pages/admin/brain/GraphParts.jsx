import React, { memo } from 'react';
import { FileText, FolderKanban, Hash, History, Newspaper } from 'lucide-react';
import { inkOn } from './mapPreferences';
import { OTHER } from './subjects';
import { UNDATED_COLOR, nodeRecency, recencyColor } from './recencyScale';
import { LABEL_GAP } from './graphLabels';

// Everything here is drawn once and then moved by paintGraph.js, which finds
// the parts by their data- attributes. Nothing here reads a position.

/** The picture in a node says what kind of item it is, in every colour mode. */
export const TYPE_ICONS = {
  note: FileText,
  conflict: History,
  topic: Hash,
  project: FolderKanban,
  reference: Newspaper,
};

export function subjectFill(subject, theme) {
  return theme.subjects[subject?.index] ?? theme.nodes.reference;
}

/**
 * A node's fill in the chosen colour mode, as one function for the canvas,
 * the details and the list, so all three always agree (#2292).
 */
export function fillWith({ theme, colors, colourBy, range, subjects }) {
  const bySubject = new Map(subjects.list.map((s) => [s.key, subjectFill(s, theme)]));
  return (node) => {
    if (colourBy === 'subject') return bySubject.get(subjects.of.get(node.id));
    if (colourBy === 'type') return colors[node.type] || theme.nodes.reference;
    const position = nodeRecency(node, range);
    return position === null ? UNDATED_COLOR : recencyColor(position);
  };
}

/** Text that keeps its size on screen while the map is zoomed. */
const STEADY = { transform: 'scale(var(--map-inverse, 1))' };

/** One title under its node. */
function NodeLabel({ lines, fontSize, theme, strong }) {
  return (
    <g style={STEADY} className="pointer-events-none">
      <text
        textAnchor="middle"
        fill={theme.text}
        stroke={theme.background}
        strokeWidth="3"
        strokeLinejoin="round"
        paintOrder="stroke"
        style={{ fontSize, fontWeight: strong ? 600 : 450 }}
      >
        {lines.map((line, i) => (
          <tspan key={i} x="0" y={LABEL_GAP + fontSize * (0.85 + i * 1.25)}>
            {line}
          </tspan>
        ))}
      </text>
    </g>
  );
}

const GraphNodeView = ({ node, radius, fill, state, lines, fontSize, theme, handlers }) => {
  const Icon = TYPE_ICONS[node.type] || FileText;
  const icon = radius * 1.05;
  const active = state === 'active';
  return (
    <g
      data-node={node.id}
      className="brain-node group cursor-grab outline-none active:cursor-grabbing focus-visible:opacity-100"
      role="button"
      tabIndex={0}
      aria-label={`Explore ${node.title}`}
      aria-pressed={active}
      opacity={state === 'faded' ? 0.16 : 1}
      {...handlers}
    >
      <title>{node.title}</title>
      <circle r={Math.max(radius + 6, 22)} fill="transparent" />
      {active && <circle r={radius + 11} fill={fill} fillOpacity="0.28" />}
      <circle
        r={radius}
        fill={fill}
        stroke={active ? theme.text : theme.ring}
        strokeWidth={active ? 3 : 2}
      />
      <circle
        r={radius + 5}
        fill="none"
        stroke={theme.text}
        strokeWidth="2"
        className="opacity-0 group-focus-visible:opacity-100"
      />
      <Icon
        x={-icon / 2}
        y={-icon / 2}
        width={icon}
        height={icon}
        color={inkOn(fill)}
        strokeWidth="2"
        aria-hidden="true"
      />
      {lines && (
        <g transform={`translate(0,${radius})`}>
          <NodeLabel lines={lines} fontSize={fontSize} theme={theme} strong={active} />
        </g>
      )}
    </g>
  );
};
export const GraphNode = memo(GraphNodeView);

// How far along the link each arrow of the selected item's links sits.
const FLOW_STOPS = [0.16, 0.26, 0.74, 0.84];

function Flow({ color, back }) {
  return (
    <g data-flow={back ? 'back' : 'out'}>
      {FLOW_STOPS.map((stop) => (
        <g key={stop} style={{ transform: `translateX(calc(var(--flow-length) * ${stop}))` }}>
          <path className="brain-flow" d="M-6 -5.5L6 0L-6 5.5L-2.5 0Z" fill={color} />
        </g>
      ))}
    </g>
  );
}

/**
 * One link. Authored links are solid with an arrow; a suggestion is dashed
 * and has none, because a shared tag has no direction. `state` is `plain`,
 * `faded` or `active` (it touches the selected item, whose colour it takes);
 * an active suggestion points away from the selected item.
 */
const GraphLinkView = ({ edge, state, label, fill, back, theme }) => {
  const suggested = edge.kind === 'suggested';
  const active = state === 'active';
  const quiet = suggested ? 0.32 : 0.85;
  const dim = state === 'faded' ? 0.07 : quiet;
  // On each part and not on the group: a see-through group is painted on a
  // layer of its own, and a drag repaints a few hundred links a frame.
  const opacity = active ? 1 : dim;
  const color = active ? fill : theme.edge;
  return (
    <g data-from={edge.from} data-to={edge.to}>
      <line
        data-line=""
        opacity={opacity}
        stroke={color}
        strokeWidth={active ? 2 : 1.25}
        strokeDasharray={suggested ? '3 5' : undefined}
      />
      {!suggested && <path data-arrow="" opacity={opacity} d="M0 0L-9 4.5L-9 -4.5Z" fill={color} />}
      {active && <Flow color={fill} back={back} />}
      {state !== 'faded' && (active || !suggested) && (
        <g
          data-label={active ? 'active' : 'near'}
          className={active ? undefined : 'brain-near-only'}
        >
          <g style={STEADY} className="pointer-events-none">
            <text
              textAnchor="middle"
              y="3"
              fill={active ? theme.text : theme.muted}
              stroke={theme.background}
              strokeWidth="4"
              strokeLinejoin="round"
              paintOrder="stroke"
              style={{ fontSize: 10 }}
            >
              {label}
            </text>
          </g>
        </g>
      )}
    </g>
  );
};
export const GraphLink = memo(GraphLinkView);

const namedSubjects = (subjects, nodes) =>
  subjects.list
    .filter((subject) => subject.key !== OTHER)
    .map((subject) => ({
      ...subject,
      items: nodes.filter((node) => subjects.of.get(node.id) === subject.key),
    }))
    .filter((subject) => subject.items.length > 0);

/**
 * The tinted ground under each subject. The discs of one subject overlap
 * inside a single see-through group, so they read as one area that follows
 * its nodes when they are dragged.
 */
const SubjectAreasView = ({ subjects, nodes, theme, faded }) => (
  <g aria-hidden="true" className="pointer-events-none">
    {namedSubjects(subjects, nodes).map((subject) => (
      <g key={subject.key} opacity={faded ? 0.05 : 0.13}>
        {subject.items.map((node) => (
          <circle key={node.id} data-area={node.id} r="58" fill={subjectFill(subject, theme)} />
        ))}
      </g>
    ))}
  </g>
);
export const SubjectAreas = memo(SubjectAreasView);

/** Each subject's name above its area, over the links so none crosses it. */
const SubjectNamesView = ({ subjects, nodes, theme, faded }) => (
  <g aria-hidden="true" className="pointer-events-none" opacity={faded ? 0.35 : 1}>
    {namedSubjects(subjects, nodes).map((subject) => (
      <g key={subject.key} data-subject={subject.key}>
        <text
          textAnchor="middle"
          fill={theme.text}
          stroke={theme.background}
          strokeWidth="4"
          strokeLinejoin="round"
          paintOrder="stroke"
          style={{ ...STEADY, fontSize: 14, fontWeight: 650 }}
        >
          {subject.label}
          <tspan dx="6" fill={theme.muted} style={{ fontWeight: 400 }}>
            {subject.items.length}
          </tspan>
        </text>
      </g>
    ))}
  </g>
);
export const SubjectNames = memo(SubjectNamesView);
