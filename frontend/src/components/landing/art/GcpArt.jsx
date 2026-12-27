import React from 'react';
import SvgText from './SvgText';

/** A circle with soft petals: `petals` waves around it, a tenth of its size deep. */
function flower(cx, cy, radius, petals) {
  const points = Array.from({ length: petals * 12 }, (_, index) => {
    const angle = (2 * Math.PI * index) / (petals * 12);
    const reach = radius * (1 + 0.1 * Math.cos(petals * angle));
    return `${(cx + reach * Math.cos(angle)).toFixed(1)} ${(cy + reach * Math.sin(angle)).toFixed(1)}`;
  });
  return `M${points.join('L')}z`;
}

const SHAPES = [
  { d: flower(150, 130, 110, 8), fill: '#e8f0fe' },
  { d: flower(400, 120, 96, 5), fill: '#fce8e6' },
  { d: flower(420, 290, 104, 9), fill: '#e6f4ea' },
];

/** From an event to a chart, in the four Google colors. */
const STEPS = [
  { x: 64, y: 92, width: 172, fill: '#4285f4', name: 'Pub/Sub' },
  { x: 326, y: 86, width: 164, fill: '#ea4335', name: 'Dataflow' },
  { x: 322, y: 258, width: 172, fill: '#34a853', name: 'BigQuery' },
  { x: 92, y: 262, width: 164, fill: '#fbbc04', name: 'Looker' },
];

export default function GcpArt() {
  return (
    <svg viewBox="0 0 560 400" aria-hidden="true">
      {SHAPES.map((shape) => (
        <path key={shape.fill} d={shape.d} fill={shape.fill} />
      ))}
      <circle cx="180" cy="300" r="92" fill="#fef7e0" />
      <path
        d="M140 128H400M412 150V270M380 300H190"
        stroke="#dadce0"
        strokeWidth="6"
        fill="none"
        strokeLinecap="round"
      />
      {STEPS.map((step) => (
        <g key={step.name}>
          <rect x={step.x} y={step.y} width={step.width} height="76" rx="38" fill={step.fill} />
          <SvgText
            x={step.x + step.width / 2}
            y={step.y + 45}
            size={20}
            weight={700}
            fill="#202124"
            anchor="middle"
          >
            {step.name}
          </SvgText>
        </g>
      ))}
    </svg>
  );
}
