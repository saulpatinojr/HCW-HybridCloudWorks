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
 * A picture character (an emoji) is refused too: it is drawn in its own
 * colours and cannot be made grey. Use an icon, which takes the text colour.
 *
 * What this test reads: every source file (not tests) under the four
 * folders in ADMIN_ROOTS, with no folder left out. It does not read the
 * stylesheet for classes, and it does not read two things that can still
 * bring a colour onto an admin Page: a colour that arrives as data at run
 * time, and a class name built in a shared file outside those folders (the
 * issuer chip took one from lib/certIssuers.js until it was found in a
 * browser). So a new screen is also opened in a browser, in both themes.
 *
 * The portal was converted a few folders at a time, in four passes on
 * 2026-11-30, and until the last pass this file kept a list of the folders
 * still to do, which every check skipped. That list is gone, not kept empty:
 * there is nothing left to skip, and a way to skip a folder should not be
 * one line away. The only way to keep a colour now is a line in ALLOWED,
 * ALLOWED_VALUES or ALLOWED_PICTURES, for one file, with its reason.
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
 * Folders directly under `src/features` that are not part of the portal,
 * each with its reason. `features/editor` is an admin root because only the
 * portal opens it; a new folder there has to be put in ADMIN_ROOTS or on
 * this list, so it cannot arrive unread by accident. Empty today.
 */
const FEATURES_NOT_ADMIN = {};

/**
 * Admin files that still need a palette colour class, each with its reason
 * (a file path relative to `src`, then one sentence). Adding a line here is
 * a decision to record, not a way past the test.
 */
const ALLOWED = {
  'pages/admin/events/eventsModel.js':
    "The colour the owner picks for an event so its Calendar entries can be told apart (owner request 2026-12-17, #2228): drawn only as a dot or an edge beside the event's name, which is always printed, never as a state.",
};

/**
 * Admin files that write a colour as a value on purpose, each with its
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
  'pages/admin/brain/recencyScale.js':
    'The recency colour scale of the Second Brain map (#2292): four stops from oldest to newest, in the style of the agent-memory graph the map follows. Like the map palettes, it is data the drawing reads, not portal chrome.',
  'components/ui/dialog.jsx':
    'The dimmed backdrop behind a dialog is black in both themes; a theme token would turn it white in the dark theme.',
  'components/admin/newsletter/EmailFrame.jsx':
    "The frame an issue's email is shown in (its preview, and the sent issue) is white in both themes: the email carries its own colours and is written for the white page a mail program gives it.",
};

/**
 * Admin files that keep a picture character (an emoji) on purpose, each with
 * its reason. Empty today.
 */
const ALLOWED_PICTURES = {};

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

/** A string written between two quotes of one kind, on one line. */
const QUOTED = /(["'`])(?:(?!\1)[^\\\n]|\\.)*\1/g;

/**
 * A hex code after a space, a colon, a comma or a bracket: `#e5e7eb` in
 * `'1px solid #e5e7eb'`. Three or four characters with a letter among them
 * always count. Only looked for inside a quoted string, so a note in a
 * comment that gives a colour's hex code beside its token is left alone.
 */
const HEX_INSIDE =
  /(?<=[\s:,(])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|(?=[0-9a-fA-F]{3,4}\b)(?=\d*[a-fA-F])[0-9a-fA-F]{3,4})\b/g;

/**
 * Three or four digits after a `#` and no letter: `#123` is a colour in
 * `'1px solid #123'` and an issue number in `'see #1951'`. The characters
 * cannot tell the two apart, so the text around them does (CSS_VALUE).
 */
const DIGIT_HEX_INSIDE = /(?<=[\s:,(])#\d{3,4}\b/g;

/**
 * What marks a string as a CSS value and not a sentence: a length (`1px`,
 * `0.5rem`, `50%`), a border or shadow word, a gradient, or a property
 * with its colon (`color: #123`).
 */
const CSS_VALUE =
  /\d(?:px|rem|em|%)(?![\w-])|\b(?:solid|dashed|dotted|double|inset|gradient)\b|(?<![\w-])[a-z-]*(?:color|background|border|outline|shadow|fill|stroke)[a-z-]*\s*:/i;

/** Every hex code further inside one quoted string. */
function hexInside(text) {
  const withLetters = text.match(HEX_INSIDE) ?? [];
  const digitsOnly = CSS_VALUE.test(text) ? (text.match(DIGIT_HEX_INSIDE) ?? []) : [];
  return [...withLetters, ...digitsOnly];
}

/** The colours CSS knows by name. `currentColor`, `none`, `transparent` and `inherit` are not colours of our own and are not here. */
const NAMED_COLOURS =
  'aliceblue|antiquewhite|aqua|aquamarine|azure|beige|bisque|black|blanchedalmond|blue|blueviolet|brown|burlywood|cadetblue|chartreuse|chocolate|coral|cornflowerblue|cornsilk|crimson|cyan|darkblue|darkcyan|darkgoldenrod|darkgray|darkgreen|darkgrey|darkkhaki|darkmagenta|darkolivegreen|darkorange|darkorchid|darkred|darksalmon|darkseagreen|darkslateblue|darkslategray|darkslategrey|darkturquoise|darkviolet|deeppink|deepskyblue|dimgray|dimgrey|dodgerblue|firebrick|floralwhite|forestgreen|fuchsia|gainsboro|ghostwhite|gold|goldenrod|gray|green|greenyellow|grey|honeydew|hotpink|indianred|indigo|ivory|khaki|lavender|lavenderblush|lawngreen|lemonchiffon|lightblue|lightcoral|lightcyan|lightgoldenrodyellow|lightgray|lightgreen|lightgrey|lightpink|lightsalmon|lightseagreen|lightskyblue|lightslategray|lightslategrey|lightsteelblue|lightyellow|lime|limegreen|linen|magenta|maroon|mediumaquamarine|mediumblue|mediumorchid|mediumpurple|mediumseagreen|mediumslateblue|mediumspringgreen|mediumturquoise|mediumvioletred|midnightblue|mintcream|mistyrose|moccasin|navajowhite|navy|oldlace|olive|olivedrab|orange|orangered|orchid|palegoldenrod|palegreen|paleturquoise|palevioletred|papayawhip|peachpuff|peru|pink|plum|powderblue|purple|rebeccapurple|red|rosybrown|royalblue|saddlebrown|salmon|sandybrown|seagreen|seashell|sienna|silver|skyblue|slateblue|slategray|slategrey|snow|springgreen|steelblue|tan|teal|thistle|tomato|turquoise|violet|wheat|white|whitesmoke|yellow|yellowgreen';

/**
 * A colour given by its name to something that takes a colour: an SVG
 * attribute (`fill="red"`) or a style value (`color: 'red'`,
 * `backgroundColor: "white"`).
 */
const NAMED_COLOUR = new RegExp(
  String.raw`\b(?:fill|stroke|color|background|stopColor|floodColor|backgroundColor|borderColor|outlineColor|caretColor|accentColor|textDecorationColor)\s*[=:]\s*\{?\s*["'\x60](?:${NAMED_COLOURS})["'\x60]`,
  'gi'
);

/**
 * A picture character: anything Unicode calls pictographic (`🎉`, `🤖`,
 * `▶`, `✔`), which a phone or a browser may draw in its own colours. The
 * three marks every font draws as plain text are left out: ©, ® and ™.
 * A plain tick (`✓`) and a plain arrow (`→`) are not pictographic, so they
 * are not found.
 */
const PICTURE = /(?![©®™])\p{Extended_Pictographic}/gu;

/** Every palette colour class in `source`, in the order written. */
function paletteClasses(source) {
  return source.match(PALETTE_CLASS) ?? [];
}

/**
 * Every colour written as a value in `source`: first the ones VALUE_COLOUR
 * finds, in the order written, then a hex code further inside a string, then
 * a colour given by name.
 */
function valueColours(source) {
  const inside = (source.match(QUOTED) ?? []).flatMap(hexInside);
  return [...(source.match(VALUE_COLOUR) ?? []), ...inside, ...(source.match(NAMED_COLOUR) ?? [])];
}

/**
 * The colour names the stylesheet defines: every `--color-<name>:` line in
 * index.css (#1979). Tailwind makes `text-<name>`, `bg-<name>` and the rest
 * only for these, and for its own palette, which the check above refuses.
 */
const STYLESHEET_COLOURS = new Set(
  [...readFileSync(join(SRC, 'index.css'), 'utf8').matchAll(/--color-([a-z0-9-]+)\s*:/g)].map(
    ([, name]) => name
  )
);

/**
 * What may follow a colour utility's name without being a colour: Tailwind's
 * own words (`text-sm`, `border-dashed`, `bg-cover`, `ring-offset-2`), and the
 * three that are not a colour of our own (`transparent`, `current`,
 * `inherit`). A name that is neither these nor a stylesheet colour names a
 * colour nothing defines: it colours nothing today, and colours a converted
 * screen the day someone defines it (`text-slate-blue`).
 */
const NOT_A_COLOUR = new RegExp(
  `^(?:${[
    'transparent|current|inherit|none|auto',
    // text: size, alignment, wrapping, overflow; text-shadow is its own utility
    'xs|sm|base|lg|[2-9]?xl|left|center|right|justify|start|end|wrap|nowrap|balance|pretty|ellipsis|clip|shadow(?:-[a-z0-9-]+)?',
    // bg: attachment, clip, origin, repeat, size, position, blend, gradients
    'fixed|local|scroll|cover|contain|top|bottom|(?:left|right)-(?:top|bottom)|(?:clip|origin)-[a-z]+|repeat(?:-[a-z]+)?|no-repeat|blend-[a-z-]+|(?:linear|gradient|radial|conic)(?:-[a-z0-9-]+)?',
    // border, ring and stroke: widths, styles, collapse, spacing, sides alone
    '\\d+|solid|dashed|dotted|double|hidden|collapse|separate|spacing(?:-[a-z0-9-]+)?|[xytrblse](?:-\\d+)?|inset|offset(?:-\\d+)?',
  ].join('|')})$`
);

/**
 * A colour utility and the name after it, with any variant in front
 * (`dark:`, `hover:`) and any opacity after (`/40`) left outside the match.
 * A side of a border (`border-l-`) and a ring's offset (`ring-offset-`) are
 * part of the utility. An arbitrary value (`text-[11px]`, `bg-(--brand)`)
 * has no name and is not matched.
 */
const COLOUR_UTILITY =
  /(?<![\w-])(?:text|bg|fill|stroke|ring(?:-offset)?|border(?:-[xytrblse])?)-([a-z][a-z0-9-]*)(?![\w-])/g;

/**
 * `source` without its comments: a block comment, and a line that is only a
 * comment. A sentence in a comment ("a form's one text-field component") is
 * not a class.
 */
// A line comment starts at `//` that opens a line or follows a space, so
// the `//` of an address (`https://`, after a colon) is kept.
const withoutComments = (source) =>
  source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1');

/**
 * Every colour class in `source` whose colour name the stylesheet does not
 * define. A palette colour and white or black are left to the two checks
 * above, which have their own lists of files allowed one.
 */
function undefinedColourClasses(source) {
  return [...withoutComments(source).matchAll(COLOUR_UTILITY)]
    .filter(([, name]) => !STYLESHEET_COLOURS.has(name) && !NOT_A_COLOUR.test(name))
    .filter(([whole]) => paletteClasses(whole).length === 0 && valueColours(whole).length === 0)
    .map(([whole]) => whole);
}

/** Every picture character in `source`, in the order written. */
function pictureCharacters(source) {
  return source.match(PICTURE) ?? [];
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

/**
 * A floor under the number of files read, so a wrong path cannot make every
 * check pass on nothing. It sits well under the real count, so adding or
 * removing a few files changes nothing here.
 */
const ADMIN_FILES_AT_LEAST = 500;

/** The folders directly inside `dir`, by name. */
const foldersIn = (dir) =>
  readdirSync(dir).filter((name) => statSync(join(dir, name)).isDirectory());

const inFolder = (file, folder) => file.startsWith(`${folder}/`);
const read = (file) => readFileSync(join(SRC, file), 'utf8');

/** "file: what was found" for each admin file where `find` finds something. */
function offenders(find, allowed) {
  return adminFiles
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

describe('valueColours, further inside a string and by name', () => {
  it('finds a hex code that is not at the start of its string', () => {
    const cases = {
      "border: '1px solid #e5e7eb'": ['#e5e7eb'],
      '"0 0 0 1px #fff, 0 1px 2px #0003"': ['#fff', '#0003'],
      'boxShadow: `inset 0 0 0 2px #1F6FEBcc`': ['#1F6FEBcc'],
      "background: 'linear-gradient(#abc, #DEF012)'": ['#abc', '#DEF012'],
    };
    for (const [source, found] of Object.entries(cases)) {
      expect(valueColours(source), source).toEqual(found);
    }
  });

  it('finds a short hex code made of digits only, where the string around it is a CSS value', () => {
    // `#123` is a colour here and an issue number in a sentence. Only the
    // text around it can tell, so each of these has something CSS about it.
    const cases = {
      "border: '1px solid #123'": ['#123'],
      "boxShadow: '0 1px 2px #1234'": ['#1234'],
      "background: 'linear-gradient(#123, #4567)'": ['#123', '#4567'],
      "style: 'color: #123'": ['#123'],
      "outline: '2px dashed #999'": ['#999'],
    };
    for (const [source, found] of Object.entries(cases)) {
      expect(valueColours(source), source).toEqual(found);
    }
  });

  it('finds a colour given by its name to a colour prop or a style value', () => {
    const cases = {
      'fill="red"': ['fill="red"'],
      "stroke={'RebeccaPurple'}": ["stroke={'RebeccaPurple'"],
      "style={{ color: 'white' }}": ["color: 'white'"],
      'backgroundColor: "lightgray"': ['backgroundColor: "lightgray"'],
    };
    for (const [source, found] of Object.entries(cases)) {
      expect(valueColours(source), source).toEqual(found);
    }
  });

  it('leaves issue numbers, notes in comments and the four words that are not a colour alone', () => {
    const clean = [
      "'see the info card (#1951) and #1234'",
      "'heading #2 of 3'",
      "'fixed in #123, see also (#1984)'",
      "'Step 3: open issue #2003'",
      '// light  #FFFFFF on #18181B 17.7',
      'fill="currentColor" stroke="none"',
      "color: 'inherit', background: 'transparent'",
      'fill={CHART_INK} stroke={CHART_GREY}',
      'color="primary" variant="outline"',
      "title: 'Red team notes', tan: 'x'",
    ].join('\n');
    expect(valueColours(clean)).toEqual([]);
  });
});

describe('undefinedColourClasses (#1979)', () => {
  it('reads the colour names the stylesheet defines', () => {
    for (const name of ['muted-foreground', 'border', 'ok', 'warn-soft', 'bad-border', 'scrim']) {
      expect(STYLESHEET_COLOURS.has(name), name).toBe(true);
    }
    expect(STYLESHEET_COLOURS.has('slate-blue')).toBe(false);
  });

  it('finds a colour class whose name the stylesheet does not define', () => {
    expect(undefinedColourClasses('text-slate-blue')).toEqual(['text-slate-blue']);
    expect(
      undefinedColourClasses(
        'dark:bg-brand-ink/40 border-l-slate-blue ring-offset-glow fill-ink stroke-lavender'
      )
    ).toEqual([
      'bg-brand-ink',
      'border-l-slate-blue',
      'ring-offset-glow',
      'fill-ink',
      'stroke-lavender',
    ]);
  });

  it('leaves classes that are not colours, the tokens and the palette (refused elsewhere) alone', () => {
    const clean = [
      'text-sm text-2xl text-center text-ellipsis text-wrap text-shadow-sm',
      'border-dashed border-2 border-t-2 border-l border-x-4 border-collapse',
      'bg-cover bg-center bg-no-repeat bg-linear-to-r bg-left-top bg-clip-text',
      'ring-2 ring-inset ring-offset-2 fill-current stroke-2 stroke-none',
      'text-muted-foreground bg-muted border-border text-ok bg-warn-soft ring-ring',
      'bg-transparent text-inherit border-current',
      'text-amber-700 text-[11px] bg-(--brand) bg-white text-black/80',
    ].join(' ');
    expect(undefinedColourClasses(clean)).toEqual([]);
  });

  it('reads classes, not comments', () => {
    const source = "// a text-field component\n/* bg-ink */\nconst x = cn('text-slate-blue');";
    expect(undefinedColourClasses(source)).toEqual(['text-slate-blue']);
    const inline =
      "const y = cn('bg-glow'); // was text-slate-blue\nconst u = 'https://example.com/text-ink';";
    expect(undefinedColourClasses(inline)).toEqual(['bg-glow', 'text-ink']);
  });
});

describe('pictureCharacters', () => {
  it('finds a picture character, alone or inside a sentence', () => {
    expect(pictureCharacters("You're all caught up 🎉")).toEqual(['🎉']);
    expect(pictureCharacters("icon: '🤖', label: '▶ Play', done: '✔'")).toEqual(['🤖', '▶', '✔']);
  });

  it('leaves the characters the portal writes as plain text alone', () => {
    const plain = '© 2026 Example™ Corp® · a → b ← c ↑ ↓ ✓ saved ✕ × — … · • “quoted” 1/2 ≥ 20 №';
    expect(pictureCharacters(plain)).toEqual([]);
  });
});

describe('admin files name no colour of their own', () => {
  it('reads the admin source files', () => {
    // A wrong path would make every check below pass on nothing.
    expect(adminFiles.length).toBeGreaterThan(ADMIN_FILES_AT_LEAST);
    for (const root of ADMIN_ROOTS) {
      expect(
        adminFiles.some((file) => inFolder(file, root)),
        root
      ).toBe(true);
    }
  });

  it('has no palette colour in any admin file', () => {
    expect(
      offenders(paletteClasses, ALLOWED),
      'These admin files name a colour from the palette. Use a grey token for decoration, or toneClasses() from @/lib/status for a state (docs/standards/admin-design-system.md, "Status colours").'
    ).toEqual([]);
  });

  it('has no colour class in any admin file that the stylesheet does not define (#1979)', () => {
    expect(
      offenders(undefinedColourClasses, {}),
      'These admin files name a colour class with nothing behind it: it colours nothing today, and colours the screen the day someone defines it. Use a grey token for decoration, or toneClasses() from @/lib/status for a state.'
    ).toEqual([]);
  });

  it('has no colour written as a value in any admin file', () => {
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
    const lines = adminFiles.flatMap((file) =>
      read(file)
        .split('\n')
        .filter((line) => fill.test(line) && statusText.test(line))
        .map((line) => `${file}: ${line.trim()}`)
    );
    expect(lines).toEqual([]);
  });

  it('reads at least one file in every folder directly inside each admin root', () => {
    // No folder is named here, so a renamed folder and a new one are both
    // covered. A folder the checks read nothing from fails, which is how a
    // new way of skipping one would show.
    const folders = ADMIN_ROOTS.flatMap((root) =>
      foldersIn(join(SRC, root)).map((name) => `${root}/${name}`)
    );
    expect(folders.length).toBeGreaterThan(30);
    for (const folder of folders) {
      expect(
        adminFiles.filter((file) => inFolder(file, folder)).length,
        `${folder} holds no source file the checks read`
      ).toBeGreaterThan(0);
    }
  });

  it('accounts for every folder under src/features: an admin root, or listed with a reason', () => {
    for (const name of foldersIn(join(SRC, 'features'))) {
      const folder = `features/${name}`;
      const reason = FEATURES_NOT_ADMIN[folder];
      if (ADMIN_ROOTS.includes(folder)) {
        expect(reason, `${folder} is an admin root and also listed as not admin`).toBeUndefined();
      } else {
        expect(
          reason,
          `${folder} is new: add it to ADMIN_ROOTS if the portal draws it, or to FEATURES_NOT_ADMIN with the reason it is not read`
        ).toMatch(/\S.{10,}/);
      }
    }
    for (const folder of Object.keys(FEATURES_NOT_ADMIN)) {
      expect(foldersIn(join(SRC, 'features')), `${folder} is listed and does not exist`).toContain(
        folder.replace(/^features\//, '')
      );
    }
  });

  it('has no picture character in any admin file', () => {
    expect(
      offenders(pictureCharacters, ALLOWED_PICTURES),
      'These admin files hold a picture character (an emoji), which is drawn in its own colours. Use an icon from lucide-react, which takes the text colour.'
    ).toEqual([]);
  });

  it('allows a colour only in a file that still has one, with a reason', () => {
    const lists = [
      [ALLOWED, paletteClasses],
      [ALLOWED_VALUES, valueColours],
      [ALLOWED_PICTURES, pictureCharacters],
    ];
    for (const [allowed, find] of lists) {
      for (const [file, reason] of Object.entries(allowed)) {
        expect(reason, `${file} needs a reason`).toMatch(/\S.{10,}/);
        expect(adminFiles, `${file} is not an admin source file`).toContain(file);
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

describe('the scrim behind a hand-made overlay dims the page in both themes', () => {
  // The three overlays the portal draws by hand used the rail colour, which
  // in the dark theme is almost the page's own colour (1.03 to 1), so the
  // page behind was not dimmed. They use one token now: black at part
  // strength, the same in both themes.
  it('maps the class and holds the token as black at part strength', () => {
    expect(declarations('\n@theme inline {')['color-scrim']).toBe('var(--admin-scrim)');
    const scrim = declarations('\n:root {\n  --admin-rail')['admin-scrim'];
    const strength = Number(/^rgb\(0 0 0 \/ (0\.\d+)\)$/.exec(scrim)?.[1]);
    expect(strength, scrim).toBeGreaterThanOrEqual(0.5);
    expect(strength, scrim).toBeLessThanOrEqual(0.8);
    for (const block of ['\n:root[data-admin] {', '\n:root.dark[data-admin] {']) {
      expect(declarations(block)['admin-scrim'], block.trim()).toBeUndefined();
    }
  });

  // The Recording Hub's routing box was the third; it became a real dialog
  // (DraftFromRecordingButton.jsx) in #1951 phase 4.
  it('is what the two overlays use, and none uses the rail colour for it', () => {
    const overlays = [
      'components/admin/certifications/shared.jsx',
      'components/admin/blog-review/BlogReviewContent.jsx',
    ];
    for (const file of overlays)
      expect(read(file), file).toMatch(/fixed inset-0[^"`]*\bbg-scrim\b/);
    const railAsScrim = adminFiles.filter((file) =>
      /fixed inset-0[^"`]*bg-rail\//.test(read(file))
    );
    expect(railAsScrim).toEqual([]);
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

// ── The sign-in cards, drawn before the admin palette is on ──────────────────
//
// The sign-in card and the "access denied" card in AdminAuthGuard.jsx are
// drawn before the admin shell puts `data-admin` on the page, so they sit on
// the public site's card, where `destructive` is the public red: 1.9 to 1 on
// the dark card (#1968). They use the bad status colour instead, which is set
// for the whole page in both themes. This holds both halves of that. The
// "access denied" card's bootstrap message is `bad` when it was refused and
// `ok` when it was granted (#2029), so `ok` is checked on the same surfaces.

/** The declarations of a block nested one level inside `@layer base`. */
function nestedDeclarations(marker) {
  const at = stylesheet.indexOf(marker);
  if (at < 0) throw new Error(`no "${marker.trim()}" in the stylesheet`);
  const open = stylesheet.indexOf('{', at);
  const block = stylesheet.slice(open, stylesheet.indexOf('\n  }', open));
  return Object.fromEntries(
    [...block.matchAll(/--([a-z0-9-]+):\s*([^;]+);/g)].map(([, name, value]) => [
      name,
      value.trim(),
    ])
  );
}

describe('the sign-in cards show their error in a red that can be read', () => {
  const siteLight = nestedDeclarations('@layer base {\n  :root {');
  const siteDark = { ...siteLight, ...nestedDeclarations('\n  .dark {') };
  const PUBLIC = {
    light: { site: siteLight, status: declarations('/* status: light */') },
    dark: { site: siteDark, status: declarations('/* status: dark */') },
  };
  const guard = read('pages/admin/AdminAuthGuard.jsx');

  it('names no destructive colour, because outside the shell it is the public red', () => {
    expect(guard).not.toMatch(/\btext-destructive\b/);
    // The sign-in error, whatever else its paragraph carries (a role, say).
    expect(guard).toMatch(/<p[^>]*className="[^"]*\btext-bad\b[^"]*"[^>]*>\s*\{error\}\s*<\/p>/);
  });

  it('shows the bootstrap message in bad when refused and ok when granted (#2029)', () => {
    expect(guard).toMatch(
      /role="alert" className="[^"]*\btext-bad\b[^"]*">\s*\{bootstrapMessage\}/
    );
    expect(guard).toMatch(
      /role="status" className="[^"]*\btext-ok\b[^"]*">\s*\{bootstrapMessage\}/
    );
  });

  for (const [theme, { site, status }] of Object.entries(PUBLIC)) {
    it(`${theme}: the bad and ok colours read on the public card and canvas`, () => {
      for (const [name, surface] of Object.entries({ card: site.card, canvas: site.background })) {
        for (const tone of ['bad', 'ok']) {
          expect(
            contrast(status[`status-${tone}`], surface),
            `${tone} on ${name}`
          ).toBeGreaterThanOrEqual(AA_TEXT);
        }
      }
    });
  }

  it('dark: the public red is the one that failed, which is why it is not used there', () => {
    expect(contrast(siteDark.destructive, siteDark.card)).toBeLessThan(AA_TEXT);
  });
});
