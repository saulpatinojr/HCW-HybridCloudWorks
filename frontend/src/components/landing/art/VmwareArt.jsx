import React from 'react';
import SvgText from './SvgText';

/** The four layers of VMware Cloud Foundation, drawn from the ground up. */
const LAYERS = [
  { y: 228, top: '#0091da', left: '#006da3', right: '#005480', name: 'vSphere, compute' },
  { y: 154, top: '#33a7e1', left: '#0083c4', right: '#006da3', name: 'vSAN, storage' },
  { y: 80, top: '#b6e2f8', left: '#7fc6e8', right: '#5bb1da', name: 'NSX, network' },
  { y: 6, top: '#e8f6fe', left: '#b6e2f8', right: '#8fd0ee', name: 'Aria, automation' },
];

export default function VmwareArt() {
  return (
    <svg viewBox="0 0 560 420" aria-hidden="true">
      {LAYERS.map(({ y, top, left, right, name }) => (
        <g key={name}>
          <path d={`M280 ${y}L500 ${y + 76}L280 ${y + 152}L60 ${y + 76}z`} fill={top} />
          <path d={`M60 ${y + 76}L280 ${y + 152}V${y + 176}L60 ${y + 100}z`} fill={left} />
          <path d={`M500 ${y + 76}L280 ${y + 152}V${y + 176}L500 ${y + 100}z`} fill={right} />
          <SvgText x={280} y={y + 121} fill={y === 228 ? '#ffffff' : '#0c2d44'} anchor="middle">
            {name}
          </SvgText>
        </g>
      ))}
    </svg>
  );
}
