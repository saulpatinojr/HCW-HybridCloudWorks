/**
 * A theme colour for something that cannot take a class.
 *
 * Most of the portal gets its colours from classes (`text-foreground`). A
 * chart drawn on a canvas cannot: it needs the colour itself. This hook
 * reads a theme token (a CSS variable such as `--foreground`, from
 * index.css) and gives back a function that turns it into a colour, with
 * the opacity asked for:
 *
 *   const ink = useThemeColour('--foreground');
 *   ink(1);     // "hsla(240, 10%, 4%, 1)"
 *   ink(0.15);  // "hsla(240, 10%, 4%, 0.15)"
 *
 * The token is read again whenever the page's theme changes (the `dark`
 * class, `data-theme` or `data-admin` on the root element), so the chart
 * follows the light and dark themes. Before the token can be read, and
 * anywhere it is not set, the function gives `undefined`, which a chart
 * treats as "use your default".
 *
 * The commas are on purpose: the chart library reads this older way of
 * writing a colour, and not the newer one with spaces and a slash.
 */
import { useCallback, useEffect, useState } from 'react';

/** The parts of the root element that switch the theme. */
const THEME_ATTRIBUTES = ['class', 'data-theme', 'data-admin'];

/** A token's value now ("240 10% 4%"), or '' where it is not set. */
function readToken(name) {
  if (typeof document === 'undefined') return '';
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

/** "240 10% 4%" and 0.15 as "hsla(240, 10%, 4%, 0.15)"; undefined for anything else. */
export function tokenColour(triple, alpha = 1) {
  const parts = String(triple ?? '')
    .trim()
    .split(/\s+/);
  if (parts.length !== 3 || parts.some((part) => !/^[\d.]+%?$/.test(part))) return undefined;
  return `hsla(${parts.join(', ')}, ${alpha})`;
}

export function useThemeColour(name) {
  const [triple, setTriple] = useState(() => readToken(name));

  useEffect(() => {
    const update = () => setTriple(readToken(name));
    update();
    const observer = new MutationObserver(update);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: THEME_ATTRIBUTES,
    });
    return () => observer.disconnect();
  }, [name]);

  return useCallback((alpha = 1) => tokenColour(triple, alpha), [triple]);
}
