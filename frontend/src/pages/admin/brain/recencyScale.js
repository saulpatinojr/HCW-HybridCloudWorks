// Recency encoding for the map, in the style of an agent-memory graph:
// the colour of a node says when its item was last touched, and the
// legend names the oldest and newest dates the loaded items span.
// Pure numbers and strings only — no DOM, no storage.

// Oldest → newest: blue, violet, rose, orange. Exported so the legend
// gradient and the node fills come from one list of stops.
export const RECENCY_STOPS = ['#2563eb', '#7c3aed', '#db2777', '#ea580c'];
// Items with no trusted date stay neutral instead of borrowing a stop.
export const UNDATED_COLOR = '#94a3b8';

// The moment an item was last touched, in ms, or null. `updatedAt` is the
// author's last save; references also carry `datedAt` (made or published)
// and everything carries `createdAt`. The first value that parses wins.
export function itemStamp(node) {
  for (const key of ['updatedAt', 'datedAt', 'createdAt']) {
    const ms = Date.parse(node?.[key] || '');
    if (Number.isFinite(ms)) return ms;
  }
  return null;
}

// The span of the loaded items: { min, max } in ms, or null when nothing
// carries a date. One dated item gives min === max.
export function recencyRange(nodes) {
  let min = null;
  let max = null;
  for (const node of nodes) {
    const ms = itemStamp(node);
    if (ms === null) continue;
    min = min === null ? ms : Math.min(min, ms);
    max = max === null ? ms : Math.max(max, ms);
  }
  return min === null ? null : { min, max };
}

// Where an item sits on the 0–1 recency scale, or null when it has no
// date. A span of one day lands mid-scale: it is both ends at once.
export function nodeRecency(node, range) {
  if (!range) return null;
  const ms = itemStamp(node);
  if (ms === null) return null;
  if (range.max === range.min) return 0.5;
  return (ms - range.min) / (range.max - range.min);
}

const channels = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

// The scale colour at position t (0 oldest → 1 newest), linearly mixed
// between the two stops around it. Out-of-range t is clamped.
export function recencyColor(t) {
  const clamped = Math.max(0, Math.min(1, Number.isFinite(t) ? t : 0));
  const span = RECENCY_STOPS.length - 1;
  const at = clamped * span;
  const index = Math.min(Math.floor(at), span - 1);
  const mix = at - index;
  const from = channels(RECENCY_STOPS[index]);
  const to = channels(RECENCY_STOPS[index + 1]);
  const channel = (a, b) =>
    Math.round(a + (b - a) * mix)
      .toString(16)
      .padStart(2, '0');
  return `#${channel(from[0], to[0])}${channel(from[1], to[1])}${channel(from[2], to[2])}`;
}

// 'YYYY-MM-DD' for the legend's date ends.
export function formatDay(value) {
  const ms = typeof value === 'number' ? value : Date.parse(value || '');
  return Number.isFinite(ms) ? new Date(ms).toISOString().slice(0, 10) : '';
}

// 'YYYY-MM-DD HH:mm' for the fact card's Updated line, in UTC like the
// API writes them.
export function formatStamp(value) {
  const ms = typeof value === 'number' ? value : Date.parse(value || '');
  if (!Number.isFinite(ms)) return '';
  const iso = new Date(ms).toISOString();
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)}`;
}
