/**
 * The admin portal is grey, with three status colours (#1951).
 *
 * The rule, from docs/standards/admin-design-system.md ("Status colours"):
 * an admin file never names a colour from Tailwind's palette (the built-in
 * colour scale, `text-amber-700`, `bg-sky-50` and the like), and never
 * writes a colour as a value (`#6366f1`, `rgba(59, 130, 246, 0.2)`,
 * `text-white`). Decoration uses the grey theme tokens
 * (`text-muted-foreground`, `bg-muted`, `border-border`). A colour that
 * means a state comes from the tone helper,
 * `toneClasses('ok' | 'warn' | 'bad' | 'neutral')` in lib/status.js, so the
 * state is named where it is used and the colour is written once.
 *
 * What this test reads: the source files (not tests) under the four folders
 * in ADMIN_ROOTS. It does not read the stylesheet for classes, and it does
 * not read a colour that arrives as data at run time.
 *
 * The portal is being converted a few folders at a time, so the folders not
 * done yet are listed in NOT_YET_CONVERTED. That list only gets shorter: one
 * test fails when a listed folder has no palette colour left (take it off),
 * and another fails when the list grows.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

const FRONTEND = process.cwd();
const SRC = join(FRONTEND, 'src');

/**
 * Where admin code lives, relative to `src`. `components/ui` holds the
 * shared building blocks the portal draws (the public site draws some of
 * them too). `features/editor` is the article editor, which only the portal
 * opens.
 */
const ADMIN_ROOTS = ['components/admin', 'pages/admin', 'components/ui', 'features/editor'];

/**
 * Folders still to convert, relative to `src`. Every file under one of
 * these is skipped by the checks below. Everything else under ADMIN_ROOTS,
 * including the files directly in those folders, must be clean.
 */
const NOT_YET_CONVERTED = [
  'components/admin/ai-engine',
  'components/admin/ambassador',
  'components/admin/interviews',
  'components/admin/labs',
  'components/admin/listen-and-learn',
  'components/admin/newsletter',
  'components/admin/recording-hub',
];

/**
 * The most folders the list may hold: how many it held when it was last
 * shortened. Lower this number each time a folder comes off the list.
 */
const MOST_FOLDERS_LEFT = 7;

/**
 * Converted files that still need a palette colour class, each with its
 * reason (a file path relative to `src`, then one sentence). Empty today.
 * Adding a line here is a decision to record, not a way past the test.
 */
const ALLOWED = {};

/**
 * Converted files that write a colour as a value on purpose, each with its
 * reason. The same rule applies: a line here is a decision.
 */
const ALLOWED_VALUES = {
  'components/admin/social/socialView.js':
    "Each social network's own brand colour, on that network's mark only; cards, chips and words beside it are grey.",
  'components/admin/shared/IntegrationBadge.jsx':
    "A vendor's own brand colour on that vendor's mark, with white or black lettering on it; it is the vendor's colour to choose, not ours.",
  'components/admin/platform-settings/TelegramReconnectPanel.jsx':
    'The white frame round the Telegram QR picture: a code is scanned against white, whatever the theme.',
  'pages/admin/brain/mapPreferences.js':
    'The four colour schemes the owner picks from for the Second Brain map (Appearance), with a colour per kind of note that the owner can also change; the map is a drawing with a setting of its own, not portal chrome.',
  'components/ui/dialog.jsx':
    'The dimmed backdrop behind a dialog is black in both themes; a theme token would turn it white in the dark theme.',
};

const HUES =
  'slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose';

/**
 * A palette colour class: any utility name, then a palette hue, then its
 * shade. `text-amber-700`, `bg-sky-50`, `border-l-blue-500` and
 * `ring-offset-red-600` are all found, with or without a variant in front
 * (`dark:`, `hover:`) and an opacity after (`/40`), because those sit
 * outside what this matches. The utility is not checked against a list, so
 * a utility Tailwind adds later is found as well.
 */
const PALETTE_CLASS = new RegExp(String.raw`(?<![\w-])[a-z][a-z-]*-(?:${HUES})-\d{2,3}\b`, 'g');

/**
 * A colour written as a value instead of a token:
 *   - white or black as a class (`text-white`, `bg-black/80`);
 *   - a hex code at the start of a string or inside a class's square
 *     brackets (`fill="#6366f1"`, `text-[#f00]`);
 *   - a colour function given numbers (`rgba(59, 130, 246, 0.2)`,
 *     `bg-[rgb(0,0,0)]`). `hsl(var(--muted-foreground))` is a token, not
 *     numbers, and is left alone.
 */
const VALUE_COLOUR =
  /(?<![\w-])[a-z][a-z-]*-(?:white|black)\b(?!-)|["'`[]#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})\b|\b(?:rgba?|hsla?|oklch|oklab)\(\s*[\d.]/g;

/** Every palette colour class in `source`, in the order written. */
function paletteClasses(source) {
  return source.match(PALETTE_CLASS) ?? [];
}

/** Every colour written as a value in `source`, in the order written. */
function valueColours(source) {
  return source.match(VALUE_COLOUR) ?? [];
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
const read = (file) => readFileSync(join(SRC, file), 'utf8');
const coloursIn = (file) => paletteClasses(read(file));
const convertedFiles = adminFiles.filter(
  (file) => !NOT_YET_CONVERTED.some((folder) => inFolder(file, folder))
);

/** "file: what was found" for each converted file where `find` finds something. */
function offenders(find, allowed) {
  return convertedFiles
    .filter((file) => !Object.hasOwn(allowed, file))
    .map((file) => ({ file, found: [...new Set(find(read(file)))] }))
    .filter(({ found }) => found.length > 0)
    .map(({ file, found }) => `${file}: ${found.join(' ')}`);
}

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

  it('finds a palette colour on any utility, such as one side of a border', () => {
    // Each of these got past the first version of this test, which only knew
    // a fixed list of utilities with the colour straight after.
    const missedBefore = [
      'border-l-blue-500',
      'border-l-amber-500/60',
      'border-t-red-300',
      'border-x-sky-200',
      'border-s-emerald-500',
      'inset-ring-red-500',
      'drop-shadow-red-500',
      'text-shadow-red-500',
    ];
    for (const name of missedBefore) {
      expect(paletteClasses(`flex ${name} gap-2`), name).toEqual([name.replace(/\/\d+$/, '')]);
    }
  });

  it('leaves the grey tokens, the status tokens and plain words alone', () => {
    const clean =
      'text-muted-foreground bg-muted border-border text-ok bg-warn-soft border-bad-border gap-2 text-2xl grid-cols-4 to-blue-ish border-l-4 red-500 blue-500/20';
    expect(paletteClasses(clean)).toEqual([]);
  });
});

describe('valueColours', () => {
  it('finds white, black, hex codes and colour functions given numbers', () => {
    const cases = {
      'text-white': ['text-white'],
      'dark:bg-black/80': ['bg-black'],
      'text-[#f00]': ['[#f00'],
      'bg-[rgb(0,0,0)]': ['rgb(0'],
      'fill="#6366f1"': ['"#6366f1'],
      "color: '#26A5E4'": ["'#26A5E4"],
      "'rgba(59, 130, 246, 0.2)'": ['rgba(5'],
      "'hsl(240 5% 34%)'": ['hsl(2'],
    };
    for (const [source, found] of Object.entries(cases)) {
      expect(valueColours(source), source).toEqual(found);
    }
  });

  it('leaves tokens, issue numbers and ordinary words alone', () => {
    const clean = [
      'hsl(var(--muted-foreground))',
      'var(--color-border)',
      'whitespace-nowrap',
      'the info card (#1951)',
      'href="#status-colours"',
      'text-foreground bg-background',
      'bg-(--brand)',
    ].join(' ');
    expect(valueColours(clean)).toEqual([]);
  });
});

describe('admin files name no colour of their own', () => {
  it('reads the admin source files', () => {
    // A wrong path would make every check below pass on nothing.
    expect(adminFiles.length).toBeGreaterThan(330);
    for (const root of ADMIN_ROOTS) {
      expect(
        adminFiles.some((file) => inFolder(file, root)),
        root
      ).toBe(true);
    }
  });

  it('has no palette colour in a converted file', () => {
    expect(
      offenders(paletteClasses, ALLOWED),
      'These admin files name a colour from the palette. Use a grey token for decoration, or toneClasses() from @/lib/status for a state (docs/standards/admin-design-system.md, "Status colours").'
    ).toEqual([]);
  });

  it('has no colour written as a value in a converted file', () => {
    expect(
      offenders(valueColours, ALLOWED_VALUES),
      'These admin files write a colour as a value (white, black, a hex code, or rgb() and the like). Use a theme token: a class such as text-foreground, or hsl(var(--muted-foreground)) where a class cannot reach.'
    ).toEqual([]);
  });

  it('never puts status-coloured text on the rail, a filled button or the ink chip', () => {
    // The status text colours are checked on the card, the canvas, the hover
    // fill and their own soft background. On these three dark (or, in the
    // dark theme, light) fills they are too faint, so the pair is refused.
    const fill = /(?<![\w-])bg-(?:primary|rail|foreground)(?![\w/-])/;
    const statusText = /(?<![\w-])text-(?:ok|warn|bad)(?![\w-])/;
    const lines = convertedFiles.flatMap((file) =>
      read(file)
        .split('\n')
        .filter((line) => fill.test(line) && statusText.test(line))
        .map((line) => `${file}: ${line.trim()}`)
    );
    expect(lines).toEqual([]);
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

  it('never lets the list of folders still to convert grow', () => {
    expect(
      NOT_YET_CONVERTED.length,
      'NOT_YET_CONVERTED got longer. It is the list of folders written before the grey rule, and it only shrinks: write a new folder with the grey tokens and toneClasses() instead of adding it here.'
    ).toBeLessThanOrEqual(MOST_FOLDERS_LEFT);
    expect(new Set(NOT_YET_CONVERTED).size, 'a folder is listed twice').toBe(
      NOT_YET_CONVERTED.length
    );
  });

  it('allows a colour only in a file that still has one, with a reason', () => {
    const lists = [
      [ALLOWED, paletteClasses],
      [ALLOWED_VALUES, valueColours],
    ];
    for (const [allowed, find] of lists) {
      for (const [file, reason] of Object.entries(allowed)) {
        expect(reason, `${file} needs a reason`).toMatch(/\S.{10,}/);
        expect(convertedFiles, `${file} is not a converted admin source file`).toContain(file);
        expect(find(read(file)).length, `${file} has no such colour left`).toBeGreaterThan(0);
      }
    }
  });
});

// ── What the stylesheet must keep ────────────────────────────────────────────

const stylesheet = readFileSync(join(SRC, 'index.css'), 'utf8').replace(/\r\n/g, '\n');

/** The `--name: value;` lines of the block that starts after `marker` in `css`. */
function declarations(marker, css = stylesheet) {
  const at = css.indexOf(marker);
  if (at < 0) throw new Error(`no "${marker.trim()}" in the stylesheet`);
  const open = css.indexOf('{', at);
  const block = css.slice(open, css.indexOf('\n}', open));
  return Object.fromEntries(
    [...block.matchAll(/--([a-z0-9-]+):\s*([^;]+);/g)].map(([, name, value]) => [
      name,
      value.trim(),
    ])
  );
}

describe('the theme keeps a class for every token the portal uses', () => {
  // Tailwind only makes `text-ok` if `--color-ok` is in the `@theme inline`
  // block. A line dropped from there makes no error anywhere: the class
  // simply stops colouring anything. So each line is held here.
  const theme = declarations('\n@theme inline {');

  it('maps each status colour: text, soft background and border', () => {
    for (const tone of ['ok', 'warn', 'bad']) {
      expect(theme[`color-${tone}`], tone).toBe(`hsl(var(--status-${tone}))`);
      expect(theme[`color-${tone}-soft`], tone).toBe(`hsl(var(--status-${tone}-soft))`);
      expect(theme[`color-${tone}-border`], tone).toBe(`hsl(var(--status-${tone}-border))`);
    }
  });

  it('maps each colour of the shared tab strip', () => {
    expect({
      tabs: theme['color-tabs'],
      foreground: theme['color-tabs-foreground'],
      active: theme['color-tabs-active'],
      activeForeground: theme['color-tabs-active-foreground'],
      ring: theme['color-tabs-ring'],
      offset: theme['color-tabs-offset'],
    }).toEqual({
      tabs: 'var(--tabs-list)',
      foreground: 'var(--tabs-list-foreground)',
      active: 'var(--tabs-active)',
      activeForeground: 'var(--tabs-active-foreground)',
      ring: 'var(--tabs-ring)',
      offset: 'var(--tabs-ring-offset)',
    });
  });
});

describe('the public site keeps the tab strip it always had', () => {
  // The tab strip (components/ui/tabs.jsx) used to name Tailwind's greys
  // itself: gray-800 for the strip, gray-400 for its text and focus ring,
  // gray-900 and white for the selected tab. It now reads tokens, and
  // outside the portal those tokens must hold exactly those greys, or the
  // public site changes. They are compared with Tailwind's own file, so
  // "tidying" one to a different grey fails here.
  const tailwind = declarations(
    '@theme default {',
    readFileSync(join(FRONTEND, 'node_modules', 'tailwindcss', 'theme.css'), 'utf8').replace(
      /\r\n/g,
      '\n'
    )
  );
  const site = declarations('\n:root {\n  --admin-rail');

  it("reads Tailwind's greys", () => {
    for (const name of ['color-gray-400', 'color-gray-800', 'color-gray-900', 'color-white']) {
      expect(tailwind[name], name).toMatch(/^(oklch\(|#)/);
    }
  });

  it('holds the six values at the root, outside the portal', () => {
    expect({
      'tabs-list': site['tabs-list'],
      'tabs-list-foreground': site['tabs-list-foreground'],
      'tabs-active': site['tabs-active'],
      'tabs-active-foreground': site['tabs-active-foreground'],
      'tabs-ring': site['tabs-ring'],
      'tabs-ring-offset': site['tabs-ring-offset'],
    }).toEqual({
      'tabs-list': tailwind['color-gray-800'],
      'tabs-list-foreground': tailwind['color-gray-400'],
      'tabs-active': tailwind['color-gray-900'],
      'tabs-active-foreground': tailwind['color-white'],
      'tabs-ring': tailwind['color-gray-400'],
      'tabs-ring-offset': tailwind['color-gray-900'],
    });
  });
});

// ── The status colours can be read ───────────────────────────────────────────
//
// Contrast is how far apart two colours are in brightness, as a ratio. Text
// needs 4.5 to 1 against what it sits on (WCAG level AA). The values are read
// from index.css, so this checks what ships; the same numbers are in the
// table in docs/standards/admin-design-system.md.

const AA_TEXT = 4.5;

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

/** A colour as red, green and blue: a "H S% L%" triple, or one already worked out. */
const asRgb = (colour) => (Array.isArray(colour) ? colour : rgbOf(colour));

/**
 * `top` drawn at part strength over `under`, as the browser mixes them:
 * `bg-muted/50` on the card is `blend(muted, card, 0.5)`.
 */
function blend(top, under, strength) {
  const [above, below] = [asRgb(top), asRgb(under)];
  return above.map((channel, index) => channel * strength + below[index] * (1 - strength));
}

/** Brightness as WCAG defines it (relative luminance). */
function luminance(colour) {
  const [r, g, b] = asRgb(colour).map((c) =>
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

      it(`${theme}: ${tone} text also reads on another tone's soft background and on the half-strength grey fill`, () => {
        // Two more surfaces a status colour sits on: a row tinted for one
        // state with a note in another (an overdue credential's reminder),
        // and `bg-muted/50`, the grey fill at half strength over the card
        // or the canvas (a day outside the month, a card's header).
        const text = tokens[`status-${tone}`];
        const surfaces = {
          'the ok soft background': tokens['status-ok-soft'],
          'the warn soft background': tokens['status-warn-soft'],
          'the bad soft background': tokens['status-bad-soft'],
          'half-strength grey on the card': blend(tokens.muted, tokens.card, 0.5),
          'half-strength grey on the canvas': blend(tokens.muted, tokens.background, 0.5),
        };
        for (const [name, surface] of Object.entries(surfaces)) {
          expect(contrast(text, surface), `${tone} on ${name}`).toBeGreaterThanOrEqual(AA_TEXT);
        }
      });
    }

    it(`${theme}: the bad text falls under 4.5 to 1 when its cell is faded, which is why nothing fades it`, () => {
      // The number behind the rule in admin-tones.test.jsx: a failed
      // calendar item (bad text on its soft background) inside a cell drawn
      // at 70% strength over the canvas. It was about 3.6 to 1.
      const text = blend(tokens['status-bad'], tokens.background, 0.7);
      const soft = blend(tokens['status-bad-soft'], tokens.background, 0.7);
      expect(contrast(text, soft)).toBeLessThan(AA_TEXT);
      expect(contrast(tokens['status-bad'], tokens['status-bad-soft'])).toBeGreaterThanOrEqual(
        AA_TEXT
      );
    });

    it(`${theme}: mixing works the way the browser draws a part-strength colour`, () => {
      expect(blend('0 0% 0%', '0 0% 100%', 0.5)).toEqual([0.5, 0.5, 0.5]);
      expect(blend(tokens.muted, tokens.card, 1)).toEqual(rgbOf(tokens.muted));
      expect(blend(tokens.muted, tokens.card, 0)).toEqual(rgbOf(tokens.card));
    });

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

    it(`${theme}: the switch's knob stands out from its track, on and off, and on reads apart from off`, () => {
      // components/ui/switch.jsx: on is a primary track with a
      // primary-foreground knob; off is a muted track with a
      // muted-foreground knob and edge. 3 to 1 is WCAG's bar for the parts
      // of a control (1.4.11, non-text contrast).
      const parts = 3;
      expect(contrast(tokens['primary-foreground'], tokens.primary)).toBeGreaterThanOrEqual(parts);
      expect(contrast(tokens['muted-foreground'], tokens.muted)).toBeGreaterThanOrEqual(parts);
      expect(contrast(tokens['muted-foreground'], tokens.card)).toBeGreaterThanOrEqual(parts);
      expect(contrast(tokens.primary, tokens.muted)).toBeGreaterThanOrEqual(parts);
    });
  }
});
