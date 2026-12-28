/**
 * palette.js — a pack's colors for one picture. pack.json names every color
 * by its role (`@ink`), and this turns the role into the color the article's
 * provider and the picture's ground give it.
 */
import { StylePackRefused } from '../refusal.js';
import { shadesOf } from './color.js';

/** The grounds a picture can stand on; a cover always has `color`. */
export const GROUNDS = Object.freeze(['color', 'white', 'night']);

/** One field color for each provider, and the rest worked out from it. */
function providerRoles({ providers, derive, grounds }, provider, ground) {
  const own = providers[provider];
  const { from, ...set } = grounds[ground];
  const field = from ? providers[from] : own;
  const shades = shadesOf(field, derive);
  const known = { ...shades, provider: own, night: from ? field : own };
  const roles = { page: shades.field, ...shades, provider: own };
  for (const [role, value] of Object.entries(set)) roles[role] = value.startsWith('@') ? (known[value.slice(1)] ?? field) : value;
  return roles;
}

/**
 * @param {object} colors - `colors` of pack.json
 * @param {string} provider
 * @param {string} ground - one of GROUNDS
 * @param {Record<string, object>} gradients - `look.gradients` of pack.json
 * @returns {{ roles: Record<string, string>, colorOf: (value: string) => string }}
 */
export function paletteFor(colors, provider, ground, gradients) {
  const roles = colors.kind === 'fixed' ? colors.palette : providerRoles(colors, provider, ground);
  const known = (names, name) => {
    if (!Object.hasOwn(names, name)) throw new StylePackRefused(`pack.json uses the color ${name}, but does not say what it is. Nothing was changed.`);
    return name;
  };
  const colorOf = (value) => {
    if (value.startsWith('gradient:')) return `url(#${known(gradients, value.slice('gradient:'.length))})`;
    return value.startsWith('@') ? roles[known(roles, value.slice(1))] : value;
  };
  return { roles, colorOf };
}
