// @vitest-environment node
/**
 * Every page keeps to the site's one design system.
 *
 * The rules are written, with the reason for each, in
 * docs/standards/site-design-system.md. This test holds the ones a file can
 * be read for: one spacing scale, one set of text sizes, one page width, one
 * set of corners, and colours a person can see. It reads every source file
 * under `src` (not the tests), the public site and the admin portal alike,
 * and the stylesheet.
 *
 * What it cannot see is a page as it is drawn: whether something is cut off,
 * overlaps or reads in the wrong order. Open a changed page in a browser at a
 * phone's width, at 1280px and at 1440px, in both themes.
 *
 * If this test names your file, change the class to the nearest step the
 * message gives. Do not add a step to the scale for one page.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = join(process.cwd(), 'src');

/** Tailwind's numbers for 0, 2, 4, 8, 12, 16, 24, 32, 40, 48, 64, 80 and 96px. */
const SPACING = new Set([
  '0',
  'px',
  '0.5',
  '1',
  '2',
  '3',
  '4',
  '6',
  '8',
  '10',
  '12',
  '16',
  '20',
  '24',
]);

/**
 * A few places need more than a page's normal space, each with its reason: a
 * file path relative to `src`, then the classes it may use. A line here is a
 * decision to record, not a way past the test.
 */
const ALLOWED_SPACING = {
  // Not space: these set the drawn height of a logo inside its row.
  'pages/shared/HomePage.jsx': ['py-[3px]'],
  'components/home/ProviderStrip.jsx': ['py-[7px]'],
};

/** Every source file under `dir`, tests left out, and `data`, where exam codes such as MB-230 live. */
function sourceFiles(dir) {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) return path === join(SRC, 'data') ? [] : sourceFiles(path);
    return /\.(jsx?|tsx?)$/.test(entry) && !/\.test\.|\.spec\./.test(entry) ? [path] : [];
  });
}

const files = sourceFiles(SRC).map((path) => ({
  name: relative(SRC, path).split(sep).join('/'),
  // A comment may quote a class it warns about.
  text: readFileSync(path, 'utf8').replace(/\/\*[\s\S]*?\*\/|(^|\s)\/\/.*$/gm, '$1'),
}));

/** Every match of `pattern` in the source, as "file: match", once each. */
function find(pattern, keep = () => true) {
  const found = new Set();
  for (const { name, text } of files) {
    for (const match of text.matchAll(pattern)) {
      if (keep(match, name)) found.add(`${name}: ${match[0].trim()}`);
    }
  }
  return [...found];
}

// A class starts a string or follows a space, with any `md:` or `hover:`
// before it. The lookahead keeps `p-4` from matching inside a longer word.
const START = String.raw`(?<=["'\`\s:!])`;
const END = String.raw`(?=["'\`\s]|$)`;

describe('one spacing scale', () => {
  it('uses only the steps 0, 2, 4, 8, 12, 16, 24, 32, 40, 48, 64, 80 and 96px', () => {
    const pattern = new RegExp(
      `${START}-?(?:p|px|py|pt|pr|pb|pl|ps|pe|m|mx|my|mt|mr|mb|ml|ms|me|gap|gap-x|gap-y|space-x|space-y)-(\\d+(?:\\.\\d+)?|\\[[\\d.]+(?:px|rem)\\])${END}`,
      'g'
    );
    expect(
      find(
        pattern,
        ([cls, step], name) => !SPACING.has(step) && !ALLOWED_SPACING[name]?.includes(cls)
      )
    ).toEqual([]);
  });
});

describe('one set of text sizes', () => {
  it('sets no text size in pixels, so text grows with the reader’s own setting', () => {
    expect(find(new RegExp(`${START}text-\\[[\\d.]+px\\]`, 'g'))).toEqual([]);
  });

  it('uses no weight heavier than bold', () => {
    expect(find(new RegExp(`${START}font-(?:black|extrabold)${END}`, 'g'))).toEqual([]);
  });

  it('sizes a Material Symbols icon with an icon-16 to icon-96 class', () => {
    // Google's stylesheet sets these icons to 24px and wins over `text-sm`,
    // so a text size here looks right in the code and does nothing.
    const icons = find(/(["'`])[^"'`]*\bmaterial-symbols-outlined\b[^"'`]*\1/g, ([cls]) =>
      /(?:^|[\s:"'`])text-(?:xs|sm|base|lg|\d?xl|\[)/.test(cls)
    );
    expect(icons).toEqual([]);
  });

  it('draws small icons at 16px, not 14px', () => {
    expect(find(new RegExp(`${START}[hw]-3\\.5${END}`, 'g'))).toEqual([]);
  });
});

describe('one page frame', () => {
  it('has one <main> on a page, the one the layouts draw', () => {
    const LAYOUTS = /^(App\.jsx|components\/.*(?:Layout|Shell)\.jsx|components\/layout\/)/;
    expect(find(/<main\b/g, (_, name) => !LAYOUTS.test(name))).toEqual([]);
  });

  it('takes its width from page-width or page-shell, not from a class of its own', () => {
    expect(
      find(
        new RegExp(
          `${START}max-w-(?:screen-\\w+|\\[(?:9[6-9]\\d|1[0-9]{3})px\\]|[2-4]\\d\\d)${END}`,
          'g'
        )
      )
    ).toEqual([]);
  });

  it('centres no public page at a width of its own', () => {
    const own = /(["'`])[^"'`]*\bmx-auto\b[^"'`]*\1/g;
    expect(
      find(
        own,
        ([cls], name) =>
          !/(^|\/)admin\//.test(name) && /(?:^|[\s"'`])max-w-[67]xl(?=[\s"'`])/.test(cls)
      )
    ).toEqual([]);
  });

  it('has no corner rounder than a card’s 12px', () => {
    expect(find(new RegExp(`${START}rounded(?:-[trbl]{1,2})?-[2-4]xl${END}`, 'g'))).toEqual([]);
  });
});

describe('colours a person can see', () => {
  const css = readFileSync(join(SRC, 'index.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

  /** The `--name: h s% l%` colours set in the rule with exactly this selector. */
  function tokens(selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const out = {};
    for (const [, body] of css.matchAll(
      new RegExp(`(?:^|[}\\s])${escaped}\\s*\\{([^}]*)\\}`, 'g')
    )) {
      for (const [, key, h, s, l] of body.matchAll(
        /--([\w-]+):\s*([\d.]+)\s+([\d.]+)%\s+([\d.]+)%/g
      )) {
        out[key] = [Number(h), Number(s) / 100, Number(l) / 100];
      }
    }
    return out;
  }

  function luminance([h, s, l]) {
    const a = s * Math.min(l, 1 - l);
    const channel = (n) => {
      const k = (n + h / 30) % 12;
      const v = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * channel(0) + 0.7152 * channel(8) + 0.0722 * channel(4);
  }

  function contrast(a, b) {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  }

  it.each([
    ['light', ':root'],
    ['dark', '.dark'],
  ])('draws field edges and the focus ring at 3:1 or more, %s theme', (_, selector) => {
    const theme = { ...tokens(':root'), ...tokens(selector) };
    for (const name of ['input', 'ring']) {
      expect(theme[name], `--${name} is not set`).toBeDefined();
      expect(
        contrast(theme[name], theme.background),
        `--${name} on the page background`
      ).toBeGreaterThanOrEqual(3);
    }
  });
});
