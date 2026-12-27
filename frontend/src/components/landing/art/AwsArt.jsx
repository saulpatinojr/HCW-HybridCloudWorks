import React from 'react';
import SvgText from './SvgText';

/** One name, answered by the nearest healthy region. */
const REGIONS = [
  { x: 70, y: 250, name: 'us-west-2' },
  { x: 190, y: 210, name: 'us-east-1', nearest: true },
  { x: 330, y: 180, name: 'eu-west-1' },
  { x: 430, y: 250, name: 'ap-south-1' },
  { x: 500, y: 310, name: 'ap-southeast-2' },
];

const DOTS = Array.from({ length: 27 * 12 }, (_, index) => {
  const column = index % 27;
  const row = Math.floor(index / 27);
  return {
    x: 20 + column * 20,
    y: 120 + row * 20,
    opacity: (0.1 + 0.032 * ((column * 7 + row * 13) % 5)).toFixed(3),
  };
});

const route = ({ x, y }) =>
  `M280 56Q${(280 + x) / 2} ${Math.round(80 + Math.abs(280 - x) * 0.12)} ${x} ${y}`;

export default function AwsArt() {
  return (
    <svg viewBox="0 0 560 360" aria-hidden="true">
      {DOTS.map((dot) => (
        <circle
          key={`${dot.x}-${dot.y}`}
          cx={dot.x}
          cy={dot.y}
          r="1.6"
          fill="#ffffff"
          opacity={dot.opacity}
        />
      ))}
      {REGIONS.map((region) => (
        <path
          key={region.name}
          d={route(region)}
          fill="none"
          stroke="#ff9900"
          strokeWidth={region.nearest ? 3 : 1.5}
          opacity={region.nearest ? 1 : 0.55}
        />
      ))}
      <rect x="196" y="16" width="168" height="56" rx="8" fill="#ff9900" />
      <SvgText x={280} y={42} size={16} weight={700} fill="#232f3e" anchor="middle">
        Route 53
      </SvgText>
      <SvgText x={280} y={61} size={14} weight={400} fill="#232f3e" anchor="middle">
        nearest healthy region
      </SvgText>
      {REGIONS.map((region) => (
        <g key={region.name}>
          <circle
            cx={region.x}
            cy={region.y}
            r={region.nearest ? 10 : 7}
            fill="#232f3e"
            stroke="#ff9900"
            strokeWidth="3"
          />
          <SvgText
            x={region.x}
            y={region.y + 30}
            size={14}
            weight={400}
            fill="#ffffff"
            anchor="middle"
          >
            {region.name}
          </SvgText>
        </g>
      ))}
    </svg>
  );
}
