/**
 * Shared looks for the Landing Zone Builder (#668): the native-control classes
 * the pricing pages established, and one fill per diagram node kind so the
 * SVG and its legend say the same thing in the same colour.
 *
 * Tailwind classes rather than inline colours, so every fill has a dark
 * variant and the theming lint rule has nothing to object to. `fill-*` and
 * `stroke-*` are Tailwind utilities that apply to SVG the way `bg-*` applies
 * to boxes.
 */
export { NATIVE_INPUT_CLASS, NATIVE_SELECT_CLASS } from '../scenario/styles';

export const LABEL_CLASS = 'font-semibold text-ink';
export const HINT_CLASS = 'm-0 text-sm text-ink-2';

/**
 * The box of each diagram node kind (lib/landingZone/diagram.js), and the
 * words on it. A management group is an area on the page's own tones, so what
 * it holds carries the colour.
 */
export const NODE_CLASS = Object.freeze({
  'management-group': 'fill-card stroke-border',
  policy: 'fill-amber-200 stroke-transparent dark:fill-amber-900',
  workspace: 'fill-emerald-200 stroke-transparent dark:fill-emerald-900',
  vnet: 'fill-soft stroke-transparent',
  spoke: 'fill-sky-200 stroke-transparent dark:fill-sky-900',
  firewall: 'fill-primary stroke-transparent',
  dns: 'fill-violet-200 stroke-transparent dark:fill-violet-900',
});

/** Each team's spokes have a colour of their own. */
export const SPOKE_CLASS = Object.freeze({
  identity: 'fill-sky-200 stroke-transparent dark:fill-sky-900',
  corp: 'fill-teal-200 stroke-transparent dark:fill-teal-900',
  online: 'fill-rose-200 stroke-transparent dark:fill-rose-900',
});

/** The same kinds as legend swatches (a box, not an SVG). */
export const SWATCH_CLASS = Object.freeze({
  'management-group': 'bg-card border-tone',
  policy: 'bg-amber-200 border-transparent dark:bg-amber-900',
  workspace: 'bg-emerald-200 border-transparent dark:bg-emerald-900',
  vnet: 'bg-soft border-transparent',
  spoke: 'bg-teal-200 border-transparent dark:bg-teal-900',
  firewall: 'bg-primary border-transparent',
  dns: 'bg-violet-200 border-transparent dark:bg-violet-900',
});

/** What each kind is, for the legend under the diagram. */
export const KIND_LABEL = Object.freeze({
  'management-group': 'Management group',
  policy: 'Policy baseline',
  workspace: 'Log Analytics workspace',
  vnet: 'Hub virtual network',
  spoke: 'Spoke virtual network',
  firewall: 'Azure Firewall',
  dns: 'Private DNS zones',
});

export const KINDS = Object.freeze(Object.keys(KIND_LABEL));

export const NODE_TEXT_CLASS = 'fill-ink';
export const FIREWALL_TEXT_CLASS = 'fill-primary-foreground';
export const PEERING_EDGE_CLASS = 'stroke-link';
