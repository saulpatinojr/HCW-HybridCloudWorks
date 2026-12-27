import React from 'react';
import SvgText from './SvgText';

/** Panes of glass, the front one open on a landing zone. */
const ZONES = [
  { x: 36, y: 138, name: 'Identity', line: 'M230 226L108 168' },
  { x: 316, y: 138, name: 'Corp', line: 'M230 226L354 168' },
  { x: 36, y: 288, name: 'Management', line: 'M230 226L108 302' },
  { x: 316, y: 288, name: 'Online', line: 'M230 226L354 302' },
];

export default function AzureArt() {
  return (
    <svg viewBox="0 0 560 360" aria-hidden="true">
      <rect x="120" y="8" width="420" height="260" rx="8" fill="#00a4ef" opacity="0.16" />
      <rect x="70" y="40" width="420" height="270" rx="8" fill="#ffffff" opacity="0.6" />
      <rect x="16" y="76" width="430" height="276" rx="8" fill="#ffffff" stroke="#c8e6f9" />
      <path d="M16 84a8 8 0 0 1 8-8h414a8 8 0 0 1 8 8v28H16z" fill="#0f2942" />
      <SvgText x={36} y={100} fill="#ffffff">
        Landing zone
      </SvgText>
      {ZONES.map((zone) => (
        <path key={zone.name} d={zone.line} stroke="#26baff" strokeWidth="2" />
      ))}
      <rect x="160" y="190" width="142" height="72" rx="4" fill="#00a4ef" />
      <SvgText x={231} y={222} fill="#0f2942" anchor="middle">
        Hub network
      </SvgText>
      <SvgText x={231} y={242} size={14} weight={400} fill="#0f2942" anchor="middle">
        Firewall, DNS
      </SvgText>
      {ZONES.map((zone) => (
        <g key={zone.name}>
          <rect x={zone.x} y={zone.y} width="112" height="48" rx="4" fill="#e1f3ff" />
          <SvgText x={zone.x + 56} y={zone.y + 29} size={14} fill="#0f2942" anchor="middle">
            {zone.name}
          </SvgText>
        </g>
      ))}
    </svg>
  );
}
