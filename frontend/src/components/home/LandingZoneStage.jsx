/**
 * The home page's opening: the Landing Zone Builder's default build, drawn,
 * with its monthly cost. Take a part out and whatever needs it goes too, as
 * in the Builder; the prices are the Builder's own (defaultFloor.js). It is a
 * taste of the tool and holds none of its code.
 */
import React, { useState } from 'react';
import { DEFAULT_BUILD_PARTS_USD as COST } from '@/lib/landingZone/defaultFloor';

/** What each part needs before it can stand. */
const NEEDS = {
  management: [],
  policy: ['management'],
  hub: [],
  firewall: ['hub'],
  identity: ['hub'],
  corp: ['hub'],
  online: ['hub'],
};

const PARTS = [
  { id: 'firewall', label: 'Firewall' },
  { id: 'identity', label: 'Identity' },
  { id: 'corp', label: 'Corp' },
  { id: 'online', label: 'Online' },
  { id: 'policy', label: 'Policy' },
  { id: 'management', label: 'Management' },
  { id: 'hub', label: 'Hub' },
];

const ALL_ON = Object.fromEntries(PARTS.map((part) => [part.id, true]));

/** The parts after one is pressed: on brings what it needs, off takes what needs it. */
export function pressPart(parts, id) {
  const next = { ...parts };
  if (parts[id]) {
    next[id] = false;
    for (const other of Object.keys(NEEDS)) {
      if (NEEDS[other].includes(id)) next[other] = false;
    }
  } else {
    next[id] = true;
    for (const needed of NEEDS[id]) next[needed] = true;
  }
  return next;
}

/** What the parts cost each month, in whole US dollars. */
export function monthlyCost(parts) {
  const spokes = ['identity', 'corp', 'online'].filter((id) => parts[id]).length;
  return (
    (parts.management ? COST.management : 0) +
    (parts.hub ? COST.hub + COST.dns : 0) +
    (parts.firewall ? COST.firewall : 0) +
    spokes * COST.spoke
  );
}

const INK = 'var(--ink)';

function Words({ x, y, size = 16, weight = 600, fill = INK, anchor = 'start', children }) {
  return (
    <text x={x} y={y} fontSize={size} fontWeight={weight} fill={fill} textAnchor={anchor}>
      {children}
    </text>
  );
}

function Tile({ at: [x, y, width, height], fill, ink = INK, name, note, size = 16, round = 16 }) {
  const middle = x + width / 2;
  const base = y + height / 2 + (note ? -4 : 6);
  return (
    <>
      <rect x={x} y={y} width={width} height={height} rx={round} fill={fill} />
      <Words x={middle} y={base} size={size} fill={ink} anchor="middle">
        {name}
      </Words>
      {note && (
        <Words x={middle} y={base + 20} size={14} weight={400} fill={ink} anchor="middle">
          {note}
        </Words>
      )}
    </>
  );
}

function Wire({ d }) {
  return <path d={d} fill="none" stroke="var(--tone)" strokeWidth="2" strokeLinecap="round" />;
}

/** The networks joined to the hub, with the tone each has here and in the app suite. */
const SPOKES = [
  { id: 'identity', name: 'Identity', note: '10.1.127.0/24', tone: 'plum' },
  { id: 'corp', name: 'Corp 1', note: '10.1.0.0/24', tone: 'teal' },
  { id: 'online', name: 'Online 1', note: '10.1.128.0/24', tone: 'pink' },
];
const SOFT = { fill: 'var(--soft)', ink: 'var(--on-soft)' };

/** The two drawings' measures: beside the words on a computer, upright on a phone. */
const WIDE = {
  view: '0 0 760 500',
  className: 'lz-plan lz-plan-wide',
  round: 28,
  title: [36, 66, 18],
  policy: [560, 40, 168, 36],
  management: { at: [34, 100, 192, 100], wire: 'M226 150H280' },
  hub: { at: [280, 100, 200, 368], name: [300, 134], range: [300, 156] },
  bastion: [300, 176, 160, 48],
  dns: [300, 236, 160, 48],
  firewall: [300, 296, 160, 152],
  spokes: [
    { at: [540, 100, 188, 96], wire: 'M480 148H540' },
    { at: [540, 228, 188, 96], wire: 'M480 276H540' },
    { at: [540, 356, 188, 96], wire: 'M480 404H540' },
  ],
  each: [36, 394],
  total: [34, 444, 50],
};
const SMALL = {
  view: '0 0 360 474',
  className: 'lz-plan lz-plan-small',
  round: 24,
  title: [18, 34, 16],
  policy: [214, 12, 132, 32],
  management: { at: [14, 366, 182, 92], wire: 'M106 340V366' },
  hub: { at: [14, 64, 182, 276], name: [30, 92], range: [30, 112] },
  bastion: [26, 124, 158, 40],
  dns: [26, 172, 158, 40],
  firewall: [26, 220, 158, 108],
  spokes: [
    { at: [224, 64, 122, 84], wire: 'M196 122H224' },
    { at: [224, 160, 122, 84], wire: 'M196 204H224' },
    { at: [224, 256, 122, 84], wire: 'M196 300H224' },
  ],
  each: [214, 392],
  total: [212, 438, 40],
};

function Plan({ plan, parts, total }) {
  const off = (id) => (parts[id] ? undefined : '');
  const [width, height] = plan.view.split(' ').slice(2);
  const [hubX, hubY, hubWidth, hubHeight] = plan.hub.at;
  return (
    <svg viewBox={plan.view} className={plan.className} aria-hidden="true">
      <rect width={width} height={height} rx={plan.round} fill="var(--low)" />
      <Words x={plan.title[0]} y={plan.title[1]} size={plan.title[2]}>
        Management groups
      </Words>
      <g data-off={off('policy')}>
        <Tile at={plan.policy} fill="var(--high)" name="Policy baseline" size={14} round={18} />
      </g>
      <g data-off={off('management')}>
        <Wire d={plan.management.wire} />
        <Tile
          at={plan.management.at}
          fill="var(--green)"
          ink="var(--on-green)"
          name="Management"
          note="Logs and automation"
        />
      </g>
      {SPOKES.map((spoke, index) => (
        <g key={spoke.id} data-off={off(spoke.id)}>
          <Wire d={plan.spokes[index].wire} />
          <Tile
            at={plan.spokes[index].at}
            fill={`var(--${spoke.tone})`}
            ink={`var(--on-${spoke.tone})`}
            name={spoke.name}
            note={spoke.note}
          />
        </g>
      ))}
      <g data-off={off('hub')}>
        <rect
          x={hubX}
          y={hubY}
          width={hubWidth}
          height={hubHeight}
          rx="22"
          fill="hsl(var(--card))"
          stroke="var(--tone)"
          strokeWidth="1.5"
        />
        <Words x={plan.hub.name[0]} y={plan.hub.name[1]}>
          Hub network
        </Words>
        <Words
          x={plan.hub.range[0]}
          y={plan.hub.range[1]}
          size={14}
          weight={400}
          fill="var(--ink-2)"
        >
          10.0.0.0/16
        </Words>
        <Tile at={plan.bastion} {...SOFT} name="Bastion" size={15} round={12} />
        <Tile at={plan.dns} {...SOFT} name="Private DNS" size={15} round={12} />
      </g>
      <g data-off={off('firewall')}>
        <Tile
          at={plan.firewall}
          fill="hsl(var(--primary))"
          ink="hsl(var(--primary-foreground))"
          name="Azure Firewall"
          note="Standard"
        />
      </g>
      <Words x={plan.each[0]} y={plan.each[1]} weight={400} fill="var(--ink-2)">
        Each month
      </Words>
      <Words x={plan.total[0]} y={plan.total[1]} size={plan.total[2]}>
        {total}
      </Words>
    </svg>
  );
}

export default function LandingZoneStage() {
  const [parts, setParts] = useState(ALL_ON);
  const total = `$${monthlyCost(parts).toLocaleString('en-US')}`;
  return (
    <div className="home-stage" data-testid="landing-zone-stage">
      <Plan plan={WIDE} parts={parts} total={total} />
      <Plan plan={SMALL} parts={parts} total={total} />
      <p id="stage-label" className="mt-4 mb-3">
        Take a part out and see what else goes with it.
      </p>
      <div className="home-chips" role="group" aria-labelledby="stage-label">
        {PARTS.map((part) => (
          <button
            key={part.id}
            type="button"
            aria-pressed={parts[part.id]}
            onClick={() => setParts((now) => pressPart(now, part.id))}
          >
            {part.label}
          </button>
        ))}
      </div>
      {/* The drawing is for the eye; this says the same thing, and says it again when it changes. */}
      <p className="sr-only" role="status">
        {`An Azure landing zone with ${
          PARTS.filter((part) => parts[part.id])
            .map((part) => part.label.toLowerCase())
            .join(', ') || 'nothing in it'
        }. About ${total} each month before any workload.`}
      </p>
    </div>
  );
}
