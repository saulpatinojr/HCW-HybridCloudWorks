/**
 * objects.js — the library of story objects.
 *
 * Each is drawn once, round the point 0,0, and used again by every cover and
 * mini picture in either style (paint.js). `stands` is what the text model
 * reads to choose one. `box` is the room it takes (left, top, right, bottom),
 * and `outline` its closed outer shape: Folio draws it large behind the
 * object, Neo-flat uses it for the shadow. `label` says an object can carry a
 * few letters from the article, and how many.
 *
 * To add one: draw it here with the brush's words (body, part, line...), and
 * the test and the style sheet (scripts/covers/style-sheet.mjs) pick it up.
 */
import { box, disc } from './paint.js';

const at = (x, y, turn, content) => `<g transform="translate(${x} ${y}) rotate(${turn})">${content}</g>`;

const CARD = box(-212, -134, 424, 268, 30);
const SLIP = 'M-96 -130H96V120l-32 -20l-32 20l-32 -20l-32 20l-32 -20l-32 20Z';
const TAPE = 'M-60 122V-40a96 96 0 0 1 96 -96h70a96 96 0 0 1 96 96V92a30 30 0 0 1 -30 30Z';
const FOLDER_BACK = 'M-196 118V-116a22 22 0 0 1 22 -22h112l40 44H174a22 22 0 0 1 22 22V118Z';
const FOLDER_FRONT = 'M-222 -6a20 20 0 0 1 20 -24H202a20 20 0 0 1 20 24L196 118a24 24 0 0 1 -24 20H-172a24 24 0 0 1 -24 -20Z';
const KEY = 'M-14 -34H214V26H184V74H142V26H104V58H62V26H-14a112 112 0 1 1 0 -60Z';
const LIST = 'M-150 -164a22 22 0 0 1 22 -22H92L150 -128V164a22 22 0 0 1 -22 22H-128a22 22 0 0 1 -22 -22Z';
const UMBRELLA = 'M-200 30a200 190 0 0 1 400 0q-34 -34 -67 0q-33 -34 -66 0q-34 -34 -67 0q-34 -34 -67 0q-33 -34 -66 0q-33 -34 -67 0Z';
const TICKET = 'M-210 -96H210V-34a34 34 0 0 0 0 68V96H-210V34a34 34 0 0 0 0 -68Z';
const PIN = 'M0 40C-20 0 -62 -26 -62 -76a62 62 0 0 1 124 0C62 -26 20 0 0 40Z';
const MAILBOX = 'M-150 90V-10a84 84 0 0 1 84 -84H92a84 84 0 0 1 84 84V90Z';
const MAP = 'M-190 -96L-64 -132L64 -96L190 -132V96L64 132L-64 96L-190 132Z';
const PLUG = 'M-84 -46H84V6a84 84 0 0 1 -168 0Z';

export const OBJECTS = Object.freeze({
  card: {
    stands: 'a spending limit or a budget that says no by itself',
    label: 14,
    box: [-212, -134, 212, 134],
    outline: CARD,
    draw: (p, { label }) =>
      p.body(CARD) + p.part(box(-176, -44, 70, 50, 10)) + p.mark('M-176 -19H-106M-141 -44V6') +
      p.line('M128 -92q12 20 0 40M148 -104q20 32 0 64M168 -116q28 44 0 88') +
      p.words('PREPAID', { x: -176, y: -72, size: 26, max: 170, anchor: 'start' }) +
      (label ? p.words(label, { x: -178, y: 78, size: 40, max: 340, anchor: 'start' }) : p.line('M-174 66H-104M-74 66H-4M26 66H96')),
  },
  statement: {
    stands: 'a bill or a report that only shows what was already spent',
    box: [-96, -130, 96, 120],
    outline: SLIP,
    draw: (p) => p.body(SLIP) + p.line('M-60 -84H20M-60 -44H60M-60 -10H60M-60 24H20') + p.words('$$$', { x: 62, y: 74, size: 40, anchor: 'end' }),
  },
  'speed-sign': {
    stands: 'a rate limit, a quota or throttling',
    label: 5,
    box: [-102, -132, 102, 124],
    outline: disc(0, -30, 96),
    draw: (p, { label }) =>
      p.limb('M0 66V118', 16) + p.body(disc(0, -30, 96)) + p.line(disc(0, -30, 70)) + p.words(label || 'MAX', { x: 0, y: -15, size: 42, max: 112 }),
  },
  'toll-booth': {
    stands: 'a gateway every request passes and pays at',
    box: [-148, -142, 160, 136],
    outline: 'M-142 -96L-75 -136L-8 -96H-20V130H-130V-96Z',
    draw: (p) =>
      p.body(box(-130, -90, 110, 220, 16)) + p.part(box(-108, -62, 66, 64, 8)) + p.part('M-142 -96L-75 -136L-8 -96Z') + p.line('M-108 40H-42') +
      at(-20, 60, -16, p.body(box(0, -14, 176, 28, 14)) + p.line('M44 -9L36 9M84 -9L76 9M124 -9L116 9', 10)) + p.solid(disc(-20, 60, 13)),
  },
  terminal: {
    stands: 'an answer from an API: accepted, declined, an error code',
    label: 5,
    box: [-92, -150, 92, 150],
    outline: box(-92, -150, 184, 300, 30),
    draw: (p, { label }) => {
      const keys = [0, 1, 2].flatMap((row) => [0, 1, 2].map((column) => ({ last: row + column === 4, d: box(-60 + column * 44, -18 + row * 40, 32, 24, 7) })));
      return (
        p.body(box(-92, -150, 184, 300, 30)) + p.solid(box(-64, -120, 128, 76, 12)) + p.wordsOnSolid(label || 'NO', { x: 0, y: -67, size: 42, max: 108 }) +
        keys.map(({ last, d }) => (last ? p.solid(d) : p.part(d))).join('')
      );
    },
  },
  stopwatch: {
    stands: 'a time limit, a wait before a retry, how long something takes',
    box: [-144, -176, 144, 144],
    outline: disc(0, 0, 138),
    draw: (p) =>
      p.limb('M-22 -170H22M0 -168V-140M98 -108l22 -22') + p.body(disc(0, 0, 138)) + p.line('M0 -120V-108M120 0H108M0 120V108M-120 0H-108') +
      p.limb('M0 0V-84M0 0L58 34') + p.solid(disc(0, 0, 14)),
  },
  'tape-measure': {
    stands: 'measuring and planning before anything is built',
    box: [-236, -142, 208, 144],
    outline: `${TAPE}M-230 62H-60V122H-230Z`,
    draw: (p) =>
      p.part('M-230 62H60V122H-230Z') + p.limb('M-230 46V142') + p.mark('M-196 66V96M-170 66V84M-144 66V96M-118 66V84M-92 66V96', 8) + p.body(TAPE) +
      p.part(disc(72, -8, 66)) + p.solid(disc(72, -8, 22)),
  },
  folder: {
    stands: 'a group whose rules everything inside it inherits',
    label: 10,
    box: [-224, -140, 224, 140],
    outline: `${FOLDER_BACK}${FOLDER_FRONT}`,
    draw: (p, { label }) =>
      p.body(FOLDER_BACK) + p.line('M-150 -60H140M-150 -42H140') + p.part(FOLDER_FRONT) +
      (label ? p.wordsOnPart(label, { x: 0, y: 78, size: 58, max: 330 }) : p.mark('M-60 54H60', 12)),
  },
  key: {
    stands: 'access, credentials, a permission somebody holds',
    box: [-216, -116, 220, 110],
    outline: KEY,
    draw: (p) => p.body(KEY) + p.part(disc(-128, -4, 40)),
  },
  checklist: {
    stands: 'a review, an audit, controls that are ticked off one by one',
    box: [-156, -192, 156, 192],
    outline: LIST,
    draw: (p) =>
      p.body(LIST) + p.part('M92 -180V-128H146Z') +
      [-104, -20, 64].map((y) => p.part(box(-112, y, 50, 50, 10)) + p.line(`M-34 ${y + 25}H100`)).join('') + p.mark('M-100 -80l12 12l20 -22M-100 4l12 12l20 -22', 9),
  },
  level: {
    stands: 'a baseline, and whether something has drifted from it',
    box: [-242, -68, 242, 68],
    outline: box(-236, -62, 472, 124, 26),
    draw: (p) =>
      p.body(box(-236, -62, 472, 124, 26)) + p.part(box(-84, -34, 168, 68, 34)) + p.mark('M-26 -30V30M26 -30V30', 7) + p.solid(disc(48, 0, 17)) +
      p.part(disc(-168, 0, 24)) + p.part(disc(168, 0, 24)),
  },
  phone: {
    stands: 'a mobile app or something that reaches a phone',
    box: [-110, -202, 110, 202],
    outline: box(-104, -196, 208, 392, 40),
    draw: (p) => p.body(box(-104, -196, 208, 392, 40)) + p.line('M-26 -164H26', 10) + p.part(box(-62, -116, 124, 124, 28)) + p.mark('M0 -88V-22M-28 -48L0 -20L28 -48', 13) + p.line('M-56 60H56M-56 104H16', 12),
  },
  'traffic-light': {
    stands: 'an approval gate, a release that waits for a go',
    box: [-82, -182, 82, 182],
    outline: box(-76, -176, 152, 300, 40),
    draw: (p) =>
      p.limb('M0 124V176', 18) + p.body(box(-76, -176, 152, 300, 40)) + p.solid(disc(0, -112, 34)) + p.solid(disc(0, -26, 34)) + p.part(disc(0, 62, 36)),
  },
  'fuse-box': {
    stands: 'a circuit breaker, a blast radius, one part switched off to save the rest',
    box: [-166, -156, 166, 156],
    outline: box(-160, -150, 320, 300, 28),
    draw: (p) =>
      p.body(box(-160, -150, 320, 300, 28)) + [-104, -34, 36].map((x) => p.part(box(x, -90, 48, 96, 10)) + p.solid(box(x + 12, -78, 24, 34, 6))).join('') +
      p.part(box(-104, 40, 48, 76, 10)) + p.solid(box(-92, 78, 24, 28, 6)) + p.line('M-20 60H104M-20 96H60'),
  },
  'moving-box': {
    stands: 'a migration, a workload that moves',
    label: 9,
    box: [-172, -146, 172, 146],
    outline: 'M-166 -60L-120 -140H120L166 -60V140H-166Z',
    draw: (p, { label }) =>
      p.body('M-166 -60L-120 -140H120L166 -60Z') + p.body(box(-166, -60, 332, 200, 14)) + p.part('M-34 -134H34L42 -60V-6H-42V-60Z') +
      (label ? p.words(label, { x: 0, y: 86, size: 46, max: 280 }) : p.line('M-20 44V100M-44 68L-20 42L4 68M50 44V100M26 68L50 42L74 68')),
  },
  umbrella: {
    stands: 'protection or a policy that covers everything under it',
    box: [-206, -172, 206, 190],
    outline: UMBRELLA,
    draw: (p) => p.limb('M0 -160V-172M0 10V148a34 34 0 0 1 -68 0') + p.body(UMBRELLA) + p.part('M-67 30Q-60 -104 0 -160Q60 -104 67 30q-34 -34 -67 0q-34 -34 -67 0Z'),
  },
  scale: {
    stands: 'a trade-off, two options weighed against each other',
    box: [-206, -160, 206, 166],
    outline: 'M-200 -20H-60a70 70 0 0 1 -140 0ZM60 40H200a70 70 0 0 1 -140 0ZM-80 128H80V160H-80Z',
    draw: (p) =>
      p.limb('M0 -110V130M-130 -124L130 -80') + p.line('M-130 -122L-192 -20M-130 -122L-68 -20M130 -78L68 40M130 -78L192 40') +
      p.body('M-200 -20H-60a70 70 0 0 1 -140 0Z') + p.body('M60 40H200a70 70 0 0 1 -140 0Z') + p.body(box(-80, 128, 160, 32, 14)) + p.part(disc(0, -110, 22)),
  },
  magnifier: {
    stands: 'an investigation, monitoring, finding the cause',
    box: [-152, -156, 168, 172],
    outline: disc(-30, -34, 116),
    draw: (p) => p.limb('M58 56L146 146', 40) + p.body(disc(-30, -34, 116)) + p.part(disc(-30, -34, 78)) + p.mark('M-74 -30H-50L-36 -62L-18 0L-6 -30H16', 9),
  },
  calendar: {
    stands: 'a date, an expiry, something that runs on a schedule',
    label: 4,
    box: [-156, -168, 156, 156],
    outline: box(-150, -130, 300, 280, 28),
    draw: (p, { label }) =>
      p.body(box(-150, -130, 300, 280, 28)) + p.part('M-150 -50V-102a28 28 0 0 1 28 -28H122a28 28 0 0 1 28 28V-50Z') + p.limb('M-74 -162V-108M74 -162V-108', 15) +
      (label ? p.words(label, { x: 0, y: 94, size: 120, max: 240 }) : p.line('M-86 4H-58M-14 4H14M58 4H86M-86 50H-58M-14 50H14M58 50H86M-86 96H-58M-14 96H14', 20)),
  },
  map: {
    stands: 'a plan for where everything goes, a landing zone, a network layout',
    box: [-196, -170, 196, 138],
    outline: MAP,
    draw: (p) => p.body(MAP) + p.line('M-64 -132V96M64 -96V132') + p.line('M-150 70Q-110 10 -92 40M-34 60Q0 90 34 56', 9) + at(110, -6, 0, p.part(`${PIN}`) + p.solid(disc(0, -76, 22))),
  },
  safe: {
    stands: 'secrets, a vault, data that must not get out',
    box: [-156, -156, 156, 174],
    outline: box(-150, -150, 300, 300, 30),
    draw: (p) =>
      p.limb('M-96 150V168M96 150V168', 22) + p.body(box(-150, -150, 300, 300, 30)) + p.line(box(-114, -114, 228, 228, 18)) + p.part(disc(0, 0, 62)) +
      p.mark('M0 -62V-34M0 62V34M-62 0H-34M62 0H34', 9) + p.solid(disc(0, 0, 18)),
  },
  toolbox: {
    stands: 'a set of platform tools or a shared module library',
    box: [-196, -136, 196, 136],
    outline: 'M-190 -50H190V104a26 26 0 0 1 -26 26H-164a26 26 0 0 1 -26 -26Z',
    draw: (p) =>
      p.limb('M-70 -60V-104a24 24 0 0 1 24 -24H46a24 24 0 0 1 24 24V-60', 18) + p.body('M-190 -50a20 20 0 0 1 20 -20H170a20 20 0 0 1 20 20V104a26 26 0 0 1 -26 26H-164a26 26 0 0 1 -26 -26Z') +
      p.line('M-190 18H190') + p.part(box(-34, -10, 68, 58, 10)),
  },
  plug: {
    stands: 'an integration, a connector, two systems joined',
    box: [-96, -132, 96, 196],
    outline: PLUG,
    draw: (p) => p.limb('M-40 -126V-46M40 -126V-46', 20) + p.limb('M0 90V130q0 30 34 30H70', 18) + p.body(PLUG) + p.part('M12 -34L-24 26H2L-12 72L32 10H4Z'),
  },
  thermometer: {
    stands: 'load, health or usage that climbs toward a limit',
    box: [-74, -196, 110, 190],
    outline: 'M-38 60V-152a38 38 0 0 1 76 0V60a68 68 0 1 1 -76 0Z',
    draw: (p) =>
      p.body('M-38 60V-152a38 38 0 0 1 76 0V60a68 68 0 1 1 -76 0Z') + p.part(`${box(-14, -60, 28, 150, 14)}`) + p.part(disc(0, 118, 38)) + p.limb('M66 -140H102M66 -90H88M66 -40H102M66 10H88', 9),
  },
  ticket: {
    stands: 'temporary access, a session, a pass that is good for one trip',
    label: 9,
    box: [-216, -102, 216, 102],
    outline: TICKET,
    draw: (p, { label }) =>
      p.body(TICKET) + p.line('M96 -72V-50M96 -20V2M96 32V54M96 78V80') + p.part(box(-160, -56, 60, 60, 12)) + p.mark('M-144 -26l12 12l20 -24', 8) +
      (label ? p.words(label, { x: -160, y: 58, size: 40, max: 220, anchor: 'start' }) : p.line('M-156 40H40')) + p.line('M-72 -40H40M-72 -10H0') + p.line('M132 -50V50M150 -50V50M172 -50V50', 9),
  },
  mailbox: {
    stands: 'messages, events or a queue that waits to be read',
    box: [-156, -136, 200, 190],
    outline: MAILBOX,
    draw: (p) =>
      p.limb('M10 90V184', 22) + p.body(MAILBOX) + p.line('M-66 -94a84 84 0 0 1 84 84V90') + p.part(box(-108, -6, 84, 54, 8)) + p.mark('M-104 0L-66 26L-28 0', 7) + p.limb('M112 -10V-112', 14) + p.part(box(112, -124, 68, 42, 8)),
  },
  ladder: {
    stands: 'steps, levels, going up one stage at a time',
    box: [-96, -196, 96, 196],
    outline: 'M-90 190L-66 -190H66L90 190H50L36 -150H-36L-50 190Z',
    draw: (p) => p.limb('M-72 186L-56 -186M72 186L56 -186', 24) + [-130, -56, 18, 92].map((y, step) => p.part(box(-62 - step * 3, y, 124 + step * 6, 26, 10))).join(''),
  },
  blueprint: {
    stands: 'an architecture, a design, infrastructure written as code',
    box: [-206, -146, 206, 146],
    outline: 'M-170 -140H200V140H-170a30 30 0 0 1 -30 -30V-110a30 30 0 0 1 30 -30Z',
    draw: (p) =>
      p.body(box(-170, -140, 370, 280, 12)) + p.part(box(-200, -140, 60, 280, 30)) + p.line('M-90 90V-40L10 -96L110 -40V90ZM-20 90V20H40V90M150 -96V90M136 -96H164M136 90H164'),
  },
  'spare-tire': {
    stands: 'a backup, failover, disaster recovery',
    box: [-162, -162, 162, 162],
    outline: disc(0, 0, 156),
    draw: (p) =>
      p.body(disc(0, 0, 156)) + p.line('M0 -138V-120M98 -98L85 -85M138 0H120M98 98L85 85M0 138V120M-98 98L-85 85M-138 0H-120M-98 -98L-85 -85', 11) + p.part(disc(0, 0, 90)) +
      [0, 72, 144, 216, 288].map((turn) => at(0, 0, turn, p.solid(disc(0, -52, 13)))).join('') + p.solid(disc(0, 0, 20)),
  },
  suitcase: {
    stands: 'portability, something that runs in more than one cloud',
    label: 9,
    box: [-186, -166, 186, 136],
    outline: box(-180, -100, 360, 230, 34),
    draw: (p, { label }) =>
      p.limb('M-56 -100V-136a22 22 0 0 1 22 -22H34a22 22 0 0 1 22 22V-100', 18) + p.body(box(-180, -100, 360, 230, 34)) + p.line('M-120 -100V130M120 -100V130') +
      (label ? p.words(label, { x: 0, y: 34, size: 44, max: 200 }) : p.part(disc(0, 14, 46)) + p.mark('M-44 14H44M0 -30Q-34 14 0 58Q34 14 0 -30', 6)),
  },
});

export const OBJECT_NAMES = Object.freeze(Object.keys(OBJECTS));
