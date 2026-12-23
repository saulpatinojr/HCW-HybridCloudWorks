/**
 * One colour per subject (subjects.js), in a fixed order. Each list was run
 * through a palette checker against its canvas (at least 3 to 1, and told
 * apart in the common kinds of colour blindness). Each area also carries its
 * subject's name, so colour is never the only sign.
 */
const LIGHT_SUBJECTS = Object.freeze([
  '#2a78d6',
  '#d4551f',
  '#15895f',
  '#b07900',
  '#c23b74',
  '#4a3aa7',
]);
const DARK_SUBJECTS = Object.freeze([
  '#3987e5',
  '#d95926',
  '#199e70',
  '#c98500',
  '#d55181',
  '#9085e9',
]);
export const PALETTES = {
  cloud: {
    label: 'Cloud',
    background: '#f1f5fb',
    glow: '#ffffff',
    text: '#26364d',
    muted: '#52657b',
    edge: '#52657b',
    border: '#cbd5e1',
    ring: '#ffffff',
    subjects: LIGHT_SUBJECTS,
    nodes: {
      note: '#0369a1',
      conflict: '#b45309',
      topic: '#7c3aed',
      project: '#047857',
      reference: '#64748b',
    },
  },
  paper: {
    label: 'Paper',
    background: '#ffffff',
    glow: '#f8fafc',
    text: '#253247',
    muted: '#52657b',
    edge: '#52657b',
    border: '#d5dce5',
    ring: '#ffffff',
    subjects: LIGHT_SUBJECTS,
    nodes: {
      note: '#1d4ed8',
      conflict: '#b45309',
      topic: '#7e22ce',
      project: '#047857',
      reference: '#64748b',
    },
  },
  warm: {
    label: 'Warm',
    background: '#faf5eb',
    glow: '#fffdf7',
    text: '#493c32',
    muted: '#756252',
    edge: '#756252',
    border: '#ddd0b9',
    ring: '#ffffff',
    subjects: LIGHT_SUBJECTS,
    nodes: {
      note: '#0369a1',
      conflict: '#a64714',
      topic: '#9333a3',
      project: '#3f6d36',
      reference: '#776659',
    },
  },
  night: {
    label: 'Night',
    background: '#0f1a20',
    glow: '#17252d',
    text: '#e8f1f4',
    muted: '#9fb3bd',
    edge: '#7d95a1',
    border: '#2b3f4a',
    ring: '#e8f1f4',
    subjects: DARK_SUBJECTS,
    nodes: {
      note: '#38bdf8',
      conflict: '#fb923c',
      topic: '#c084fc',
      project: '#34d399',
      reference: '#a6b5ca',
    },
  },
};
/**
 * The scheme the map uses while the owner has chosen none (`palette: null`):
 * Night in the portal's dark theme, Cloud in the light one (#1987). A scheme
 * the owner picks under Appearance is kept in both themes.
 */
export const THEME_PALETTES = Object.freeze({ light: 'cloud', dark: 'night' });
// The two inks an icon can be drawn in on top of a node's fill.
const INKS = { dark: '#0f1a20', light: '#ffffff' };
const linear = (channel) =>
  channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
/** The ink that stands out more on a #rrggbb fill, the owner's own included. */
export function inkOn(fill) {
  const [r, g, b] = [1, 3, 5].map((i) => linear(parseInt(fill.slice(i, i + 2), 16) / 255));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.3 ? INKS.dark : INKS.light;
}
/**
 * What a node's fill means: `subject` paints what the item is about (its
 * main tag), `type` paints the item type, `recency` paints when the item was last touched on a blue → violet → rose
 * → orange scale, in the style of an agent-memory graph (#2292).
 */
export const COLOUR_MODES = Object.freeze(['subject', 'type', 'recency']);
export const DEFAULT_APPEARANCE = { palette: null, fontSize: 11, colourBy: 'subject', colors: {} };
const KEY = 'hcw.brain.map.appearance.v1';
// 2 since the map can colour by subject. Before that, `type` was written on
// every save as the default, so it does not count as the owner's choice.
const VERSION = 2;
/** The scheme to draw: the owner's choice, or the one for the theme in use. */
export function paletteFor(appearance, dark) {
  return appearance?.palette ?? THEME_PALETTES[dark ? 'dark' : 'light'];
}
export function normalizeAppearance(value) {
  const palette = Object.hasOwn(PALETTES, value?.palette) ? value.palette : null;
  const fontSize = Number.isFinite(value?.fontSize)
    ? Math.max(9, Math.min(14, value.fontSize))
    : 11;
  const colourBy = COLOUR_MODES.includes(value?.colourBy) ? value.colourBy : 'subject';
  const colors = Object.fromEntries(
    Object.entries(value?.colors || {}).filter(
      ([key, color]) => Object.hasOwn(PALETTES.cloud.nodes, key) && /^#[\da-f]{6}$/i.test(color)
    )
  );
  return { palette, fontSize, colourBy, colors };
}
export function loadAppearance() {
  try {
    const stored = JSON.parse(localStorage.getItem(KEY));
    if (stored && stored.version !== VERSION && stored.colourBy === 'type') delete stored.colourBy;
    return normalizeAppearance(stored);
  } catch {
    return { ...DEFAULT_APPEARANCE };
  }
}
export function saveAppearance(value) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ version: VERSION, ...normalizeAppearance(value) }));
  } catch {
    /* Styles still work when browser storage is unavailable. */
  }
}
export function nodeHeading(item) {
  const explicit =
    typeof item.properties?.heading === 'string' ? item.properties.heading.trim() : '';
  return (explicit || item.title || 'Untitled note').split(/\s+/).slice(0, 4).join(' ');
}
