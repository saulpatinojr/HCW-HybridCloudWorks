import React from 'react';
import { cn } from '@/lib/utils';
import { coverSeed } from '@/lib/coverTopic';

/**
 * The picture of an article, an episode or a talk that has none of its own.
 *
 * It is drawn, not stored: the provider's official colours and corners, a
 * subject in the middle that says what the piece is about, and a ground that
 * differs from one piece to the next, so a list of them does not repeat one
 * tile. The subject keeps to the middle 510px of the 1200 by 630 sheet, so a
 * square crop of it is whole too. It holds no words and says nothing a title
 * beside it does not, so a screen reader passes it by.
 *
 * Each palette is [deep, main, light, soft]. `r` is the theme's card corner
 * (index.css) at this drawing's size.
 */
const PALETTES = {
  hcw: { colors: ['#1b2250', '#3f4c94', '#8fa2ee', '#dfe5fd'], r: 40 },
  azure: { colors: ['#0f2942', '#00a4ef', '#26baff', '#e1f3ff'], r: 16 },
  aws: { colors: ['#232f3e', '#ff9900', '#ffad32', '#ffe4c2'], r: 28 },
  gcp: { colors: ['#202124', '#4285f4', '#fbbc04', '#e8f0fe'], r: 56, extra: '#ea4335' },
  vmware: { colors: ['#0c2d44', '#0091da', '#33a7e1', '#d2eefc'], r: 6 },
  github: { colors: ['#101411', '#57606a', '#909692', '#eaeef2'], r: 16 },
  finops: { colors: ['#064e3b', '#10b981', '#34d399', '#d1fae5'], r: 24 },
  terraform: { colors: ['#2d1e3d', '#7b42bc', '#9567c9', '#eaddff'], r: 0 },
  docker: { colors: ['#0b1f44', '#1d63ed', '#4a82f1', '#d6e3fc'], r: 22 },
  ansible: { colors: ['#3d0a0a', '#ee0000', '#f23333', '#feecec'], r: 44 },
};

/**
 * The three grounds a drawing can stand on, and the colours that show on each.
 * `ink` is for marks on white, which is white on every ground.
 */
const GROUNDS = [
  ([deep, main, light, soft]) => ({ sheet: soft, a: main, b: light, c: deep }),
  ([deep, main, light, soft]) => ({ sheet: deep, a: main, b: light, c: soft }),
  ([deep, main, , soft]) => ({ sheet: main, a: deep, b: soft, c: '#ffffff' }),
];

/** What fills the sheet behind the subject, quiet enough to stay behind it. */
const BACKDROPS = [
  // Rings from a corner.
  ({ a }) =>
    [220, 360, 500, 640].map((radius) => (
      <circle key={radius} cx="1120" cy="40" r={radius} fill="none" stroke={a} strokeWidth="44" />
    )),
  // Slabs, each a step lower than the one before it.
  ({ a, r }) =>
    [0, 1, 2, 3, 4, 5].map((step) => (
      <rect
        key={step}
        x={step * 208 - 16}
        y={90 + step * 84}
        width="184"
        height="640"
        rx={r}
        fill={a}
      />
    )),
  // Squares, as on a plan.
  ({ a, r }) =>
    [0, 1, 2, 3, 4, 5, 6, 7].flatMap((column) =>
      [0, 1, 2, 3].map((row) => (
        <rect
          key={`${column}-${row}`}
          x={column * 158 - 30}
          y={row * 158 + 4}
          width="138"
          height="138"
          rx={Math.min(r, 69)}
          fill={a}
          opacity={(column * 3 + row * 5) % 4 === 0 ? 1 : 0.35}
        />
      ))
    ),
  // Bands across.
  ({ a }) =>
    [0, 1, 2].map((band) => (
      <path
        key={band}
        d={`M-20 ${330 + band * 130}C260 ${190 + band * 130} 520 ${470 + band * 130} 1220 ${
          230 + band * 130
        }V660H-20Z`}
        fill={a}
        opacity={0.4 + band * 0.3}
      />
    )),
];

const line = (stroke, strokeWidth = 14) => ({
  fill: 'none',
  stroke,
  strokeWidth,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
});

/** The subjects. Each is drawn inside x 390 to 810 and y 105 to 525. */
const SUBJECTS = {
  architecture: ({ a, b, c, paper, r }) => (
    <>
      <path d="M600 245v60M460 385v-80h280v80M600 305v80" {...line(c)} />
      <rect x="500" y="125" width="200" height="120" rx={r} fill={a} />
      <rect x="400" y="385" width="120" height="120" rx={r} fill={b} />
      <rect x="540" y="385" width="120" height="120" rx={r} fill={paper} />
      <rect x="680" y="385" width="120" height="120" rx={r} fill={b} />
    </>
  ),
  security: ({ a, b, ink, paper }) => (
    <>
      <path d="M600 110l175 62v136c0 108-72 178-175 217-103-39-175-109-175-217V172z" fill={a} />
      <path d="M600 110l175 62v136c0 108-72 178-175 217z" fill={b} />
      <circle cx="600" cy="285" r="46" fill={paper} />
      <path d="M600 285l34 118h-68z" fill={paper} />
      <circle cx="600" cy="285" r="16" fill={ink} />
    </>
  ),
  governance: ({ a, ink, paper, r }) => (
    <>
      <rect x="430" y="115" width="340" height="400" rx={r} fill={paper} />
      <rect x="520" y="90" width="160" height="60" rx={Math.min(r, 30)} fill={a} />
      {[215, 315, 415].map((y, row) => (
        <g key={y}>
          <rect x="465" y={y} width="60" height="60" rx={Math.min(r, 16)} fill={a} />
          <path d={`M480 ${y + 31}l11 11 20-23`} {...line(paper, 8)} />
          <path d={`M555 ${y + 30}h${row === 1 ? 120 : 170}`} {...line(ink, 16)} opacity="0.5" />
        </g>
      ))}
    </>
  ),
  cost: ({ a, b, c, paper, r }) => (
    <>
      <rect x="410" y="395" width="80" height="120" rx={Math.min(r, 20)} fill={b} />
      <rect x="510" y="325" width="80" height="190" rx={Math.min(r, 20)} fill={a} />
      <rect x="610" y="265" width="80" height="250" rx={Math.min(r, 20)} fill={b} />
      <rect x="710" y="355" width="80" height="160" rx={Math.min(r, 20)} fill={paper} />
      <path d="M400 235h400" {...line(c, 10)} strokeDasharray="28 24" />
      <circle cx="710" cy="165" r="58" fill={a} />
      <circle cx="710" cy="165" r="34" fill={paper} />
    </>
  ),
  migration: ({ a, b, c, paper, r }) => (
    <>
      {[165, 275, 385].map((y) => (
        <rect key={y} x="395" y={y} width="130" height="90" rx={Math.min(r, 24)} fill={b} />
      ))}
      <path d="M555 320h90M615 280l40 40-40 40" {...line(c, 16)} />
      <rect x="685" y="165" width="120" height="310" rx={r} fill={a} />
      {[205, 295, 385].map((y) => (
        <rect key={y} x="710" y={y} width="70" height="50" rx={Math.min(r, 12)} fill={paper} />
      ))}
    </>
  ),
  ai: ({ a, b, c, paper, r }) => (
    <>
      <path
        d="M600 315L440 190M600 315L440 440M600 315L760 190M600 315L760 440M600 315V130M600 315V500"
        {...line(c, 10)}
      />
      {[
        [440, 190],
        [760, 440],
        [600, 500],
      ].map(([x, y]) => (
        <circle key={`${x}-${y}`} cx={x} cy={y} r="42" fill={b} />
      ))}
      {[
        [440, 440],
        [760, 190],
        [600, 130],
      ].map(([x, y]) => (
        <circle key={`${x}-${y}`} cx={x} cy={y} r="30" fill={paper} />
      ))}
      <rect x="510" y="225" width="180" height="180" rx={Math.min(r, 48)} fill={a} />
      <path
        d="M600 262c8 38 15 45 53 53-38 8-45 15-53 53-8-38-15-45-53-53 38-8 45-15 53-53z"
        fill={paper}
      />
    </>
  ),
  data: ({ a, b, c, paper }) => (
    <>
      {[
        [425, a],
        [325, b],
        [225, a],
      ].map(([y, fill]) => (
        <g key={y}>
          <path d={`M440 ${y - 40}v80c0 34 72 60 160 60s160-26 160-60v-80z`} fill={fill} />
          <ellipse
            cx="600"
            cy={y - 40}
            rx="160"
            ry="56"
            fill={y === 225 ? paper : c}
            opacity={y === 225 ? 1 : 0.35}
          />
        </g>
      ))}
    </>
  ),
  hybrid: ({ a, b, c, ink, paper, r }) => (
    <>
      <path
        d="M500 320c-44 0-76-31-76-70s31-68 70-70c14-42 52-70 96-70 48 0 88 32 100 77 46 2 82 37 82 78 0 32-27 55-64 55z"
        fill={a}
      />
      <path d="M600 320v70" {...line(c, 16)} strokeDasharray="4 30" />
      {[390, 460].map((y, row) => (
        <g key={y}>
          <rect x="440" y={y} width="320" height="58" rx={Math.min(r, 16)} fill={row ? paper : b} />
          <circle cx="475" cy={y + 29} r="9" fill={ink} />
          <path d={`M640 ${y + 29}h84`} {...line(ink, 10)} opacity="0.6" />
        </g>
      ))}
    </>
  ),
  network: ({ a, b, c, paper, r }) => (
    <>
      <circle cx="600" cy="315" r="170" {...line(c, 10)} />
      <path d="M600 145v340M430 315h340" {...line(c, 10)} />
      <rect x="535" y="250" width="130" height="130" rx={r} fill={a} />
      {[
        [600, 145],
        [600, 485],
        [430, 315],
        [770, 315],
      ].map(([x, y], index) => (
        <circle key={`${x}-${y}`} cx={x} cy={y} r="38" fill={index % 2 ? paper : b} />
      ))}
    </>
  ),
  delivery: ({ a, b, c, paper }) => (
    <>
      <path
        d="M600 315c-50-76-92-110-134-110a92 92 0 0 0 0 220c42 0 84-34 134-110"
        {...line(a, 46)}
      />
      <path
        d="M600 315c50-76 92-110 134-110a92 92 0 0 1 0 220c-42 0-84-34-134-110"
        {...line(b, 46)}
      />
      <circle cx="466" cy="205" r="30" fill={paper} />
      <circle cx="734" cy="425" r="30" fill={paper} />
      <circle cx="600" cy="315" r="34" fill={c} />
    </>
  ),
  learning: ({ a, b, ink, paper }) => (
    <>
      <path d="M520 370l-40 150 68-26 52 46 52-46 68 26-40-150z" fill={b} />
      <circle cx="600" cy="265" r="155" fill={a} />
      <circle cx="600" cy="265" r="112" fill={paper} />
      <path d="M545 268l40 40 74-84" {...line(ink, 24)} />
    </>
  ),
  podcast: ({ a, b, c, paper }) => (
    <>
      {[
        [410, 90, b],
        [472, 190, a],
        [534, 300, paper],
        [596, 390, a],
        [658, 260, b],
        [720, 330, a],
        [782, 130, c],
      ].map(([x, height, fill]) => (
        <rect
          key={x}
          x={x - 20}
          y={315 - height / 2}
          width="40"
          height={height}
          rx="20"
          fill={fill}
        />
      ))}
    </>
  ),
  talk: ({ a, b, c, paper, r }) => (
    <>
      <path
        d={`M${420 + r} 120h${360 - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${200 - 2 * r}a${r} ${r} 0 0 1-${r} ${r}H640l-40 54-40-54H${420 + r}a${r} ${r} 0 0 1-${r}-${r}V${120 + r}a${r} ${r} 0 0 1 ${r}-${r}z`}
        fill={a}
      />
      <path d="M475 190h250M475 250h160" {...line(paper, 20)} />
      {[440, 520, 600, 680, 760].map((x, index) => (
        <circle key={x} cx={x} cy="465" r="34" fill={index % 2 ? c : b} />
      ))}
    </>
  ),
};

/**
 * @param {object} props
 * @param {string} [props.provider] whose colours; the site's own when it names none of the nine
 * @param {string} [props.topic] a key of SUBJECTS (lib/coverTopic.js reads it from the words)
 * @param {string} [props.seed] what tells this piece from its neighbours, such as its slug or title
 * @param {number} [props.place] its place in a list, so that no two side by side, or one above the
 *   other in a grid of three, have the same ground
 */
export default function CoverArt({
  provider,
  topic = 'architecture',
  seed = '',
  place,
  className,
}) {
  const { colors, r, extra } = PALETTES[provider] ?? PALETTES.hcw;
  const number = coverSeed(seed);
  const step = place === undefined ? number : place + Math.floor(place / 3);
  const ground = GROUNDS[step % GROUNDS.length](colors);
  const Backdrop = BACKDROPS[Math.floor(number / 3) % BACKDROPS.length];
  const Subject = SUBJECTS[topic] ?? SUBJECTS.architecture;
  // Google's own four colours: the red one takes the light places of a drawing on its blue.
  const paint = {
    ...ground,
    r,
    paper: '#ffffff',
    ink: colors[0],
    ...(extra && ground.b === colors[2] ? { a: extra } : {}),
  };
  return (
    <svg
      viewBox="0 0 1200 630"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      focusable="false"
      data-cover-art={topic}
      className={cn('block h-full w-full', className)}
    >
      <rect width="1200" height="630" fill={ground.sheet} />
      <g opacity="0.16">{Backdrop({ ...ground, a: ground.c, r })}</g>
      <g transform="translate(600 315) scale(1.2) translate(-600 -315)">{Subject(paint)}</g>
    </svg>
  );
}
