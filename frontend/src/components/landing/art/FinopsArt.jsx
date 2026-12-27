import React from 'react';
import SvgText from './SvgText';

/** Eight months of cost, against a budget: over it once, then back under. An example, not a bill. */
const MONTHS = [
  [3, 2, 2],
  [3, 2.4, 2],
  [3.4, 2.6, 2.2],
  [3.6, 3, 2.4],
  [3.8, 3.4, 2.6],
  [3.3, 3, 2.4],
  [2.8, 2.6, 2.2],
  [2.5, 2.3, 2],
];
const FILLS = ['var(--bar-1)', 'var(--bar-2)', 'var(--bar-3)'];
const KEY = [
  { x: 40, name: 'Compute' },
  { x: 170, name: 'Storage' },
  { x: 290, name: 'Network' },
];

/** The three parts of one month's bar, each standing on the one below it. */
function parts(month) {
  let top = 300;
  return month.map((value, index) => {
    const height = value * 24;
    top -= height;
    return { y: top, height: height - 3, fill: FILLS[index] };
  });
}

export default function FinopsArt() {
  return (
    <svg className="finops-chart" viewBox="0 0 560 360" aria-hidden="true">
      {[60, 120, 180, 240, 300].map((y) => (
        <path key={y} d={`M20 ${y}H540`} stroke="var(--high)" strokeWidth="1.5" />
      ))}
      {MONTHS.map((month, index) => (
        <g key={month.join()}>
          {parts(month).map((part) => (
            <rect
              key={part.fill}
              x={40 + index * 62}
              y={part.y.toFixed(1)}
              width="40"
              height={part.height.toFixed(1)}
              rx="4"
              fill={part.fill}
            />
          ))}
        </g>
      ))}
      <path d="M30 104H530" stroke="var(--ink)" strokeWidth="2" strokeDasharray="6 6" />
      <SvgText x={530} y={94} weight={700} fill="var(--ink)" anchor="end">
        Budget
      </SvgText>
      {KEY.map((entry, index) => (
        <g key={entry.name}>
          <rect x={entry.x} y="328" width="16" height="16" rx="4" fill={FILLS[index]} />
          <SvgText x={entry.x + 24} y={341} weight={500} fill="var(--ink)">
            {entry.name}
          </SvgText>
        </g>
      ))}
    </svg>
  );
}
