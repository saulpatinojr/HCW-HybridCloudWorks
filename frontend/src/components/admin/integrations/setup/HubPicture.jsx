/**
 * The picture at the top of the Setup tab: the site in the middle, joined to
 * each company it is connected to. A whole line is a connection that works, a
 * dotted one is not made yet, and a dashed one has stopped. The heading and
 * the line beside it say the same in words, so the picture itself is hidden
 * from a screen reader.
 *
 * It has the colours of the admin's frame (styles/frame.css, `.setup-hub`).
 */
import React from 'react';
import BrandLogo from '@/components/shared/BrandLogo';
import { hubWords } from './setupModel';

/** Where each one stands, three on each side of the middle. */
const SPOTS = [
  [70, 44],
  [38, 130],
  [70, 216],
  [490, 44],
  [522, 130],
  [490, 216],
];
const MIDDLE = { x: 280, y: 130 };

const QUIET = {
  wire: 'stroke-on-rail/70',
  dash: '1 9',
  node: 'fill-transparent stroke-on-rail/70',
  icon: 'text-on-rail',
};
const LOOKS = Object.freeze({
  on: { wire: 'stroke-on-rail', node: 'fill-on-rail stroke-on-rail', icon: 'text-rail' },
  needs: {
    wire: 'stroke-warn-soft',
    dash: '10 8',
    node: 'fill-warn-soft stroke-warn-soft',
    icon: 'text-warn',
  },
  busy: {
    wire: 'motion-safe:animate-pulse stroke-on-rail',
    dash: '8 8',
    node: 'fill-transparent stroke-on-rail',
    icon: 'text-on-rail',
  },
});

/** From the edge of the middle to the edge of the spot, curving into it. */
function wire(x, y) {
  const side = x < MIDDLE.x ? -1 : 1;
  const start = MIDDLE.x + side * 62;
  const bend = x - side * 90;
  const rise = y - MIDDLE.y;
  return `M${start} ${MIDDLE.y + rise * 0.18}C${bend - side * 30} ${MIDDLE.y + rise * 0.2} ${bend} ${y} ${x - side * 34} ${y}`;
}

function Spot({ card, x, y }) {
  const look = LOOKS[card.state] ?? QUIET;
  const { Icon } = card;
  return (
    <g data-spot={card.id} data-state={card.state}>
      <path
        d={wire(x, y)}
        fill="none"
        strokeWidth="3"
        strokeLinecap="round"
        strokeDasharray={look.dash}
        className={look.wire}
      />
      <circle cx={x} cy={y} r="30" strokeWidth="3" className={look.node} />
      <Icon x={x - 14} y={y - 14} width={28} height={28} className={look.icon} />
    </g>
  );
}

export default function HubPicture({ cards }) {
  const { title, line } = hubWords(cards);
  return (
    <section
      aria-labelledby="setup-hub-title"
      className="setup-hub grid items-center gap-2 overflow-hidden rounded-xl p-6 md:grid-cols-[5fr_7fr] md:px-10"
    >
      <div role="status">
        <h2 id="setup-hub-title" className="type-section-title m-0 text-on-rail">
          {title}
        </h2>
        <p className="m-0 mt-2 max-w-sm">{line}</p>
      </div>
      <svg
        viewBox="0 0 560 260"
        aria-hidden="true"
        className="h-auto w-full max-w-xl justify-self-center"
      >
        {cards.map((card, index) => (
          <Spot key={card.id} card={card} x={SPOTS[index][0]} y={SPOTS[index][1]} />
        ))}
        <circle cx={MIDDLE.x} cy={MIDDLE.y} r="62" className="fill-on-rail/15" />
        <g transform={`translate(${MIDDLE.x - 46} ${MIDDLE.y - 46})`}>
          <svg width="92" height="92">
            <BrandLogo className="size-full" />
          </svg>
        </g>
      </svg>
    </section>
  );
}
