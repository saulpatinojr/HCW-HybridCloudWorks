// @vitest-environment node
/**
 * The calendar's colours can be read. Each kind's words on its own colour,
 * and its colour as words or a mark on the page, the card and today's cell,
 * in both themes: 4.5 to 1 for words, 3 to 1 for a mark (WCAG AA).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(join(process.cwd(), 'src/styles/calendar.css'), 'utf8');

/** The `--cal-*` values under a selector. */
function values(selector) {
  const [block] = css.slice(css.indexOf(`${selector} {`)).split('}');
  return Object.fromEntries(
    [...block.matchAll(/--cal-([\w-]+): (#[0-9a-f]{6})/g)].map(([, name, hex]) => [name, hex])
  );
}

const channel = (value) => {
  const part = value / 255;
  return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
};
const light = (hex) => {
  const [r, g, b] = [1, 3, 5].map((at) => channel(parseInt(hex.slice(at, at + 2), 16)));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => {
  const [high, low] = [light(a), light(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
};

/** The backgrounds an item is drawn on: the card and the quiet group (index.css). */
const THEMES = {
  light: { tokens: values(':root'), on: ['#ffffff', '#f4f6f9'] },
  dark: { tokens: values('.dark'), on: ['#1a1c20', '#222429'] },
};

describe.each(Object.entries(THEMES))('the calendar in the %s theme', (_name, { tokens, on }) => {
  it.each(['talk', 'meet', 'exam', 'out', 'trip'])('%s can be read', (kind) => {
    expect(ratio(tokens[kind], tokens[`on-${kind}`])).toBeGreaterThanOrEqual(4.5);
    for (const background of on) {
      expect(ratio(tokens[kind], background), background).toBeGreaterThanOrEqual(4.5);
    }
  });
});
