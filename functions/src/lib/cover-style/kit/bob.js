/**
 * bob.js — the mascot of the Folio style: one drawing with parts that change.
 *
 * His name is here and nowhere else in the code. A face is a pair of eyes and
 * a mouth. The first group are moods; the second tie him to what an article
 * is about, like dollar signs for eyes on a FinOps article. The shirt is
 * optional. It carries a cloud's name in plain letters, or a simple symbol of
 * our own for a tool. It never carries a vendor's logo: their published rules
 * do not allow one on a character (docs/content/cover-style.md has the list).
 */
import { disc } from './paint.js';

export const MASCOT_NAME = 'Bob';

const both = (draw) => draw(-26) + draw(26);
const dot = (p, x, r = 8, y = -46) => p.solid(disc(x, y, r));
const flat = (p) => p.line('M-10 -20H10');
const smile = (p) => p.line('M-14 -22q14 12 28 0');
const frown = (p) => p.line('M-14 -16q14 -12 28 0');
const open = (p) => p.solid('M-17 -27H17a17 17 0 0 1 -34 0Z');
const round = (p) => p.solid(disc(0, -18, 8));

/** Each face: when to use it, and how it is drawn. */
export const FACES = Object.freeze({
  happy: { when: 'it works', draw: (p) => both((x) => dot(p, x)) + smile(p) },
  laughing: { when: 'good news', draw: (p) => p.line('M-38 -42l12 -10l12 10M14 -42l12 -10l12 10') + open(p) },
  proud: { when: 'done, and done well', draw: (p) => dot(p, -26) + p.line('M14 -46H38M-14 -22q18 12 30 -4') },
  thinking: { when: 'a choice to make', draw: (p) => both((x) => p.line(disc(x, -48, 13), 6) + dot(p, x + 5, 6, -53)) + p.line('M-4 -20H14') },
  surprised: { when: 'the bill nobody expected', draw: (p) => both((x) => p.line(disc(x, -48, 13), 6) + dot(p, x, 5, -48)) + round(p) },
  worried: { when: 'something looks wrong', draw: (p) => p.line('M-40 -62l18 -8M40 -62l-18 -8', 7) + both((x) => dot(p, x, 8, -44)) + p.line('M-16 -18q8 -9 16 0t16 0', 7) },
  tired: { when: 'up all night', draw: (p) => p.line('M-36 -44H-16M16 -44H36') + flat(p) },
  blocked: { when: 'stopped by a limit', draw: (p) => p.line('M-34 -50l14 12M-20 -50l-14 12M20 -50l14 12M34 -50l-14 12') + frown(p) },
  determined: { when: 'fixing it', draw: (p) => p.line('M-40 -68l22 9M40 -68l-22 9', 8) + both((x) => dot(p, x, 8, -42)) + flat(p) },
  confused: { when: 'the docs disagree', draw: (p) => dot(p, -26, 12) + dot(p, 26, 6) + p.line('M-12 -16L12 -23') },
  money: {
    when: 'cost and FinOps',
    draw: (p) => both((x) => p.words('$', { x, y: -31, size: 42 })) + smile(p),
  },
  secure: { when: 'security and secrets', draw: (p) => both((x) => dot(p, x, 10, -53) + p.solid(`M${x - 4} -52H${x + 4}L${x + 9} -31H${x - 9}Z`)) + flat(p) },
  code: { when: 'infrastructure as code', draw: (p) => p.line('M-20 -60L-38 -46L-20 -32M20 -60L38 -46L20 -32') + p.line('M-10 -17H10') },
  ai: {
    when: 'AI and agents',
    draw: (p) => both((x) => p.solid(`M${x} -66Q${x + 3} -49 ${x + 20} -46Q${x + 3} -43 ${x} -26Q${x - 3} -43 ${x - 20} -46Q${x - 3} -49 ${x} -66Z`)) + smile(p),
  },
  moving: { when: 'migration', draw: (p) => p.line('M-42 -58l12 12l-12 12M-24 -58l12 12l-12 12M12 -58l12 12l-12 12M30 -58l12 12l-12 12', 7) + smile(p) },
  watching: { when: 'monitoring', draw: (p) => both((x) => dot(p, x, 8, -56)) + p.line('M-44 -24H-22L-12 -40L2 -10L12 -24H44', 7) },
  approved: { when: 'compliance and approvals', draw: (p) => p.line('M-38 -46l9 10l16 -20M14 -46l9 10l16 -20') + smile(p) },
  waiting: { when: 'time limits and schedules', draw: (p) => both((x) => p.line(`${disc(x, -47, 15)}M${x} -56V-47H${x + 6}`, 6)) + flat(p) },
});

/** What a shirt carries: a name in plain letters, or a symbol of our own. */
export const SHIRTS = Object.freeze({
  azure: { shows: 'its name', draw: (p) => p.wordsOnPart('Azure', { x: 0, y: 40, size: 25, max: 74 }) },
  aws: { shows: 'its name', draw: (p) => p.wordsOnPart('AWS', { x: 0, y: 42, size: 29, max: 74 }) },
  gcp: { shows: 'its name', draw: (p) => p.wordsOnPart('GCP', { x: 0, y: 42, size: 29, max: 74 }) },
  github: { shows: 'a branch', draw: (p) => p.mark('M-12 46V22M-12 40Q12 40 12 24', 5) + [[-12, 21], [-12, 46], [12, 22]].map(([x, y]) => p.solid(disc(x, y, 6))).join('') },
  terraform: { shows: 'building blocks', draw: (p) => p.solid('M-8 16H8V30H-8ZM-18 34H-2V48H-18ZM2 34H18V48H2Z') },
  docker: { shows: 'a container', draw: (p) => p.mark('M-26 20H26V46H-26ZM-13 27V39M0 27V39M13 27V39', 5) },
  finops: { shows: 'a coin', draw: (p) => p.solid(disc(0, 33, 17)) + p.wordsOnSolid('$', { x: 0, y: 42, size: 25 }) },
  ansible: { shows: 'a playbook', draw: (p) => p.mark('M-22 20H-19M-22 33H-19M-22 46H-19M-7 20H22M-7 33H22M-7 46H10', 5) },
  vmware: { shows: 'a machine in a machine', draw: (p) => p.mark('M-24 18H24V47H-24ZM-9 28H11V38H-9Z', 5) },
});

const HEAD = 'M-36 -92H36a30 30 0 0 1 30 30V-26a30 30 0 0 1 -30 30H-36a30 30 0 0 1 -30 -30V-62a30 30 0 0 1 30 -30Z';
const BODY = 'M-46 -4H46V34a18 18 0 0 1 -18 18H-28a18 18 0 0 1 -18 -18Z';
const SHIRT = 'M-46 -2L-80 24L-64 46L-48 36V57H48V36L64 46L80 24L46 -2Z';

/** The room he takes: left, top, right, bottom. */
export const BOB_BOX = Object.freeze([-84, -138, 84, 77]);
export const BOB_OUTLINE = HEAD;

/**
 * @param {ReturnType<typeof import('./paint.js').folioBrush>} p
 * @param {{ face?: string, shirt?: string, holding?: string }} look - `holding` is a drawing in his hand
 */
export function drawBob(p, { face = 'happy', shirt = '', holding = '' } = {}) {
  const wears = Object.hasOwn(SHIRTS, shirt) ? SHIRTS[shirt] : null;
  const looks = Object.hasOwn(FACES, face) ? FACES[face] : FACES.happy;
  return (
    p.limb('M-34 22V66M34 22V66M-52 70H-20M20 70H52') + holding +
    (wears ? p.part(SHIRT) + wears.draw(p) : p.part(BODY)) +
    p.limb('M0 -110V-94') + p.part(disc(0, -122, 11)) + p.body(HEAD) + looks.draw(p)
  );
}
