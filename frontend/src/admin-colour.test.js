/**
 * The admin portal is grey, with three status colours (#1951).
 *
 * The rule, from docs/standards/admin-design-system.md ("Status colours"):
 * an admin file never names a colour from Tailwind's palette (the built-in
 * colour scale, `text-amber-700`, `bg-sky-50` and the like). Decoration uses
 * the grey theme tokens (`text-muted-foreground`, `bg-muted`,
 * `border-border`). A colour that means a state comes from the tone helper,
 * `toneClasses('ok' | 'warn' | 'bad' | 'neutral')` in lib/status.js, so the
 * state is named where it is used and the colour is written once.
 *
 * This test reads every admin source file and fails on a palette colour.
 * The portal is being converted a few folders at a time, so the folders not
 * done yet are listed in NOT_YET_CONVERTED. A second test fails when a
 * listed folder has no palette colour left, so the list can only shrink:
 * when you finish a folder, take it off the list.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = join(process.cwd(), 'src');

/** The two places admin code lives, relative to `src`. */
const ADMIN_ROOTS = ['components/admin', 'pages/admin'];

/**
 * Folders still to convert, relative to `src`. Every file under one of
 * these is skipped by the first test. Everything else under ADMIN_ROOTS,
 * including the files directly in the two root folders, must be clean.
 */
const NOT_YET_CONVERTED = [
  'components/admin/agents',
  'components/admin/ai-engine',
  'components/admin/ambassador',
  'components/admin/blog-review',
  'components/admin/calendar',
  'components/admin/calendar-alerts',
  'components/admin/certifications',
  'components/admin/cloudflare',
  'components/admin/cost',
  'components/admin/forge-studio',
  'components/admin/images',
  'components/admin/integrations',
  'components/admin/interviews',
  'components/admin/labs',
  'components/admin/linkie',
  'components/admin/listen-and-learn',
  'components/admin/newsletter',
  'components/admin/platform-settings',
  'components/admin/published',
  'components/admin/recording-hub',
  'components/admin/search-console',
  'components/admin/social',
  'components/admin/speaking-events',
  'components/admin/submit-urls',
  'pages/admin/brain',
  'pages/admin/docVault',
  'pages/admin/drafts',
  'pages/admin/editor-list',
  'pages/admin/health',
  'pages/admin/imageGallery',
  'pages/admin/livePages',
  'pages/admin/queue',
];

/**
 * Converted files that still need a palette colour, each with its reason
 * (a file path relative to `src`, then one sentence). Empty today. Adding a
 * line here is a decision to record, not a way past the test.
 */
const ALLOWED = {};

const UTILITIES =
  'text|bg|border|ring-offset|ring|fill|stroke|from|to|via|outline|decoration|divide|shadow|accent|caret|placeholder';
const HUES =
  'slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose';

/**
 * A palette colour class, such as `text-amber-700` or `bg-sky-50`. It is
 * found with or without a variant in front (`dark:`, `hover:`) and an
 * opacity after (`/40`), because those sit outside what this matches.
 */
const PALETTE_CLASS = new RegExp(String.raw`(?<![\w-])(?:${UTILITIES})-(?:${HUES})-\d{2,3}\b`, 'g');

/** Every palette colour class in `source`, in the order written. */
function paletteClasses(source) {
  return source.match(PALETTE_CLASS) ?? [];
}

const isSource = (name) => /\.(jsx|js)$/.test(name) && !/\.test\./.test(name);

/** Every source file under `dir` (not tests), as paths relative to `src`. */
function sourceFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return sourceFiles(full);
    return isSource(name) ? [relative(SRC, full).split(sep).join('/')] : [];
  });
}

const adminFiles = ADMIN_ROOTS.flatMap((root) => sourceFiles(join(SRC, root)));
const inFolder = (file, folder) => file.startsWith(`${folder}/`);
const coloursIn = (file) => paletteClasses(readFileSync(join(SRC, file), 'utf8'));

describe('paletteClasses', () => {
  it('finds a palette colour, with a variant in front or an opacity after', () => {
    expect(paletteClasses('text-amber-700 dark:text-amber-300')).toEqual([
      'text-amber-700',
      'text-amber-300',
    ]);
    expect(paletteClasses('hover:bg-sky-50/40 ring-offset-red-600')).toEqual([
      'bg-sky-50',
      'ring-offset-red-600',
    ]);
    expect(paletteClasses('group-[.destructive]:text-red-300 border-zinc-600')).toEqual([
      'text-red-300',
      'border-zinc-600',
    ]);
  });

  it('leaves the grey tokens, the status tokens and plain words alone', () => {
    const clean =
      'text-muted-foreground bg-muted border-border text-ok bg-warn-soft border-bad-border gap-2 text-2xl grid-cols-4 to-blue-ish step-to-red-500';
    expect(paletteClasses(clean)).toEqual([]);
  });
});

describe('admin files name no palette colour', () => {
  it('reads the admin source files', () => {
    // A wrong path would make every check below pass on nothing.
    expect(adminFiles.length).toBeGreaterThan(300);
  });

  it('has no palette colour in a converted file', () => {
    const offenders = adminFiles
      .filter((file) => !NOT_YET_CONVERTED.some((folder) => inFolder(file, folder)))
      .filter((file) => !Object.hasOwn(ALLOWED, file))
      .map((file) => ({ file, colours: [...new Set(coloursIn(file))] }))
      .filter(({ colours }) => colours.length > 0)
      .map(({ file, colours }) => `${file}: ${colours.join(' ')}`);
    expect(
      offenders,
      'These admin files name a colour from the palette. Use a grey token for decoration, or toneClasses() from @/lib/status for a state (docs/standards/admin-design-system.md, "Status colours").'
    ).toEqual([]);
  });

  it('lists only folders that exist', () => {
    const missing = NOT_YET_CONVERTED.filter(
      (folder) => !adminFiles.some((file) => inFolder(file, folder))
    );
    expect(missing, 'These folders hold no source file; take them off the list.').toEqual([]);
  });

  it('lists a folder only while it still has a palette colour', () => {
    const finished = NOT_YET_CONVERTED.filter(
      (folder) => !adminFiles.some((file) => inFolder(file, folder) && coloursIn(file).length > 0)
    );
    expect(
      finished,
      'These folders have no palette colour left. Take them off NOT_YET_CONVERTED so they stay that way.'
    ).toEqual([]);
  });

  it('allows a palette colour only in a file that still has one, with a reason', () => {
    for (const [file, reason] of Object.entries(ALLOWED)) {
      expect(reason, `${file} needs a reason`).toMatch(/\S.{10,}/);
      expect(adminFiles, `${file} is not an admin source file`).toContain(file);
      expect(coloursIn(file).length, `${file} has no palette colour left`).toBeGreaterThan(0);
    }
  });
});

// ── The status colours can be read ───────────────────────────────────────────
//
// Contrast is how far apart two colours are in brightness, as a ratio. Text
// needs 4.5 to 1 against what it sits on (WCAG level AA). The values are read
// from index.css, so this checks what ships; the same numbers are in the
// table in docs/standards/admin-design-system.md.

const AA_TEXT = 4.5;
const stylesheet = readFileSync(join(SRC, 'index.css'), 'utf8').replace(/\r\n/g, '\n');

/** The `--name: value;` lines of the CSS block that starts after `marker`. */
function declarations(marker) {
  const at = stylesheet.indexOf(marker);
  if (at < 0) throw new Error(`index.css has no "${marker}"`);
  const open = stylesheet.indexOf('{', at);
  const block = stylesheet.slice(open, stylesheet.indexOf('\n}', open));
  return Object.fromEntries(
    [...block.matchAll(/--([a-z-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value.trim()])
  );
}

/** "H S% L%" (how index.css writes a colour) as red, green and blue, 0 to 1. */
function rgbOf(triple) {
  const [hue, saturation, lightness] = triple.replace(/%/g, '').split(/\s+/).map(Number);
  const s = saturation / 100;
  const l = lightness / 100;
  const k = (n) => (n + hue / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const channel = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return [channel(0), channel(8), channel(4)];
}

/** Brightness as WCAG defines it (relative luminance). */
function luminance(triple) {
  const [r, g, b] = rgbOf(triple).map((c) =>
    c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  );
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(one, other) {
  const [light, dark] = [luminance(one), luminance(other)].sort((a, b) => b - a);
  return (light + 0.05) / (dark + 0.05);
}

const THEMES = {
  light: { ...declarations('\n:root[data-admin] {'), ...declarations('/* status: light */') },
  dark: { ...declarations('\n:root.dark[data-admin] {'), ...declarations('/* status: dark */') },
};

describe('the status colours pass WCAG AA in both themes', () => {
  it('works contrast out the way WCAG does', () => {
    expect(contrast('0 0% 0%', '0 0% 100%')).toBeCloseTo(21, 5);
    expect(contrast('0 0% 100%', '0 0% 100%')).toBeCloseTo(1, 5);
    // #767676 on white is the well-known "just passes" grey: 4.54 to 1.
    expect(contrast('0 0% 46.3%', '0 0% 100%')).toBeCloseTo(4.54, 1);
  });

  for (const [theme, tokens] of Object.entries(THEMES)) {
    for (const tone of ['ok', 'warn', 'bad']) {
      it(`${theme}: ${tone} text reads on the card, the canvas, the hover fill and its own soft background`, () => {
        const text = tokens[`status-${tone}`];
        const surfaces = {
          card: tokens.card,
          canvas: tokens.background,
          'hover fill': tokens.muted,
          'its soft background': tokens[`status-${tone}-soft`],
        };
        for (const [name, surface] of Object.entries(surfaces)) {
          expect(contrast(text, surface), `${tone} on ${name}`).toBeGreaterThanOrEqual(AA_TEXT);
        }
        // A border is defined for every tone, so `border-<tone>-border` draws.
        expect(tokens[`status-${tone}-border`]).toMatch(/^\d+ \d+(\.\d+)?% \d+(\.\d+)?%$/);
      });
    }

    it(`${theme}: the delete button and error text are the bad colour, and both can be read`, () => {
      expect(tokens.destructive).toBe('var(--status-bad)');
      const fill = tokens['status-bad'];
      expect(contrast(tokens['destructive-foreground'], fill)).toBeGreaterThanOrEqual(AA_TEXT);
      expect(contrast(fill, tokens.card)).toBeGreaterThanOrEqual(AA_TEXT);
    });

    it(`${theme}: grey secondary text reads on the card, the canvas and the hover fill`, () => {
      for (const surface of [tokens.card, tokens.background, tokens.muted]) {
        expect(contrast(tokens['muted-foreground'], surface)).toBeGreaterThanOrEqual(AA_TEXT);
      }
    });
  }
});
