import React from 'react';
import SvgText from './SvgText';

/** The lab image's layers, loaded as containers. */
const LOAD = [
  { x: 196, y: 28, width: 168, fill: 'var(--box-1)', name: 'your app', ink: '#ffffff' },
  { x: 108, y: 98, width: 168, fill: '#1d63ed', name: 'build tools', ink: '#ffffff' },
  { x: 284, y: 98, width: 168, fill: '#4a82f1', name: 'terraform', ink: '#0b1f44' },
  { x: 64, y: 168, width: 212, fill: '#b9cff9', name: 'base image', ink: '#0b1f44' },
  { x: 284, y: 168, width: 212, fill: 'var(--box-2)', name: 'az, kubectl', ink: '#ffffff' },
];

const ribs = ({ x, y, width }) =>
  Array.from(
    { length: Math.floor((width - 16) / 12) },
    (_, index) => `M${x + 12 + index * 12} ${y + 8}v48`
  ).join('');

const wave = (y, height) => `M0 ${y}${`q35 -${height} 70 0t70 0`.repeat(5)}V400H0z`;

export default function DockerArt() {
  return (
    <svg className="docker-ship" viewBox="0 0 560 400" aria-hidden="true">
      {LOAD.map((box) => {
        const label = box.name.length * 9.2 + 20;
        const middle = box.x + box.width / 2;
        return (
          <g key={box.name}>
            <rect x={box.x} y={box.y} width={box.width} height="64" rx="4" fill={box.fill} />
            <path d={ribs(box)} stroke="#0b1f44" strokeWidth="2" opacity="0.14" />
            <rect
              x={middle - label / 2}
              y={box.y + 19}
              width={label}
              height="26"
              rx="4"
              fill={box.fill}
            />
            <SvgText
              x={middle}
              y={box.y + 38}
              size={16}
              weight={700}
              fill={box.ink}
              anchor="middle"
            >
              {box.name}
            </SvgText>
          </g>
        );
      })}
      <path d="M28 238H532L496 300H64z" fill="var(--hull)" />
      <path d={wave(290, 14)} fill="#4a82f1" opacity="0.55" />
      <path d={wave(312, 14)} fill="#1d63ed" opacity="0.8" />
      <path d={wave(340, 12)} fill="#1450c4" />
    </svg>
  );
}
