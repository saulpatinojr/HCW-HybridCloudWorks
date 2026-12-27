import React from 'react';

/** A pull request's checks, all of them passed. */
const RUNS = [
  { name: 'lint', when: 'on: pull_request' },
  { name: 'codeql', when: 'on: push' },
  { name: 'build', when: 'needs: lint' },
  { name: 'deploy', when: 'needs: build' },
];

export default function GithubArt() {
  return (
    <ul className="hub-runs font-mono" aria-hidden="true">
      {RUNS.map((run) => (
        <li key={run.name}>
          <svg viewBox="0 0 24 24">
            <circle cx="12" cy="12" r="11" fill="currentColor" />
            <path
              d="M7 12l4 4 7-8"
              fill="none"
              stroke="hsl(var(--card))"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <b className="font-normal">{run.name}</b>
          <span>{run.when}</span>
        </li>
      ))}
    </ul>
  );
}

/*
 * A year of squares, seven to a week. The pattern is drawn from a sum and not
 * from chance, so the page built ahead of time and the page in the browser
 * hold the same one. It is a picture, not anyone's activity.
 */
const SHADES = [0.07, 0.18, 0.42, 0.68, 1];
const SQUARES = Array.from({ length: 52 * 7 }, (_, index) => {
  const week = Math.floor(index / 7);
  const day = index % 7;
  const noise = ((index * 7919 + week * 104729 + day * 1299709) % 97) / 97;
  const level = 2.2 * noise + 1.8 * Math.sin(week / 9) ** 2 * ((index * 31) % 7 > 1 ? 1 : 0.3);
  return { x: week * 18, y: day * 18, shade: SHADES[Math.min(4, Math.floor(level * 1.15))] };
});

export function GithubSquares() {
  return (
    <div className="hub-squares" aria-hidden="true">
      <svg viewBox="0 0 932 122">
        {SQUARES.map(({ x, y, shade }) => (
          <rect
            key={`${x}-${y}`}
            x={x}
            y={y}
            width="14"
            height="14"
            rx="3"
            fill="currentColor"
            opacity={shade}
          />
        ))}
      </svg>
    </div>
  );
}
