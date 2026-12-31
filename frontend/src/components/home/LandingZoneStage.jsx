/**
 * The Landing Zone Builder's default build, drawn on the home page's card for it,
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

const PARTS = Object.entries({
  firewall: 'Firewall',
  identity: 'Identity',
  corp: 'Corp',
  online: 'Online',
  policy: 'Policy',
  management: 'Management',
  hub: 'Hub',
}).map(([id, label]) => ({ id, label }));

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

/**
 * Where each part stands, in the wide drawing beside the words on a computer
 * and in the small, upright one on a phone: x and y, then width and height for
 * a box, or the size of the letters for words.
 */
const PLACES = {
  page: { wide: [760, 500, 28], small: [360, 474, 24] },
  title: { wide: [36, 66, 18], small: [18, 34, 16] },
  policy: { wide: [560, 40, 168, 36], small: [214, 12, 132, 32] },
  management: { wide: [34, 100, 192, 100], small: [14, 366, 182, 92] },
  managementWire: { wide: 'M226 150H280', small: 'M106 340V366' },
  hub: { wide: [280, 100, 200, 368], small: [14, 64, 182, 276] },
  hubName: { wide: [300, 134], small: [30, 92] },
  hubRange: { wide: [300, 156], small: [30, 112] },
  bastion: { wide: [300, 176, 160, 48], small: [26, 124, 158, 40] },
  dns: { wide: [300, 236, 160, 48], small: [26, 172, 158, 40] },
  firewall: { wide: [300, 296, 160, 152], small: [26, 220, 158, 108] },
  identity: { wide: [540, 100, 188, 96], small: [224, 64, 122, 84] },
  identityWire: { wide: 'M480 148H540', small: 'M196 122H224' },
  corp: { wide: [540, 228, 188, 96], small: [224, 160, 122, 84] },
  corpWire: { wide: 'M480 276H540', small: 'M196 204H224' },
  online: { wide: [540, 356, 188, 96], small: [224, 256, 122, 84] },
  onlineWire: { wide: 'M480 404H540', small: 'M196 300H224' },
  each: { wide: [36, 394], small: [214, 392] },
  total: { wide: [34, 444, 50], small: [212, 438, 40] },
};

function Plan({ size, parts, total }) {
  const at = (part) => PLACES[part][size];
  const off = (id) => (parts[id] ? undefined : '');
  const [width, height, round] = at('page');
  const [hubX, hubY, hubWidth, hubHeight] = at('hub');
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className={`lz-plan lz-plan-${size}`}
      aria-hidden="true"
    >
      <rect width={width} height={height} rx={round} fill="var(--low)" />
      <Words x={at('title')[0]} y={at('title')[1]} size={at('title')[2]}>
        Management groups
      </Words>
      <g data-off={off('policy')}>
        <Tile at={at('policy')} fill="var(--high)" name="Policy baseline" size={14} round={18} />
      </g>
      <g data-off={off('management')}>
        <Wire d={at('managementWire')} />
        <Tile
          at={at('management')}
          fill="var(--green)"
          ink="var(--on-green)"
          name="Management"
          note="Logs and automation"
        />
      </g>
      {SPOKES.map((spoke) => (
        <g key={spoke.id} data-off={off(spoke.id)}>
          <Wire d={at(`${spoke.id}Wire`)} />
          <Tile
            at={at(spoke.id)}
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
        <Words x={at('hubName')[0]} y={at('hubName')[1]}>
          Hub network
        </Words>
        <Words
          x={at('hubRange')[0]}
          y={at('hubRange')[1]}
          size={14}
          weight={400}
          fill="var(--ink-2)"
        >
          10.0.0.0/16
        </Words>
        <Tile at={at('bastion')} {...SOFT} name="Bastion" size={15} round={12} />
        <Tile at={at('dns')} {...SOFT} name="Private DNS" size={15} round={12} />
      </g>
      <g data-off={off('firewall')}>
        <Tile
          at={at('firewall')}
          fill="hsl(var(--primary))"
          ink="hsl(var(--primary-foreground))"
          name="Azure Firewall"
          note="Standard"
        />
      </g>
      <Words x={at('each')[0]} y={at('each')[1]} weight={400} fill="var(--ink-2)">
        Each month
      </Words>
      <Words x={at('total')[0]} y={at('total')[1]} size={at('total')[2]}>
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
      <Plan size="wide" parts={parts} total={total} />
      <Plan size="small" parts={parts} total={total} />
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
