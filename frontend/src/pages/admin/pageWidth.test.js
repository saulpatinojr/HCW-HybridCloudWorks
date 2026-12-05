// Admin Pages fill the admin's content column (#2064, item 15). The column
// itself sets the width once, in AdminLayout.jsx (`mx-auto max-w-6xl`), so a
// Page that centres itself under a width of its own (`mx-auto` with a
// `max-w-*`) ends up narrower than its neighbours. The rule is under "Spacing
// and cards" in docs/standards/admin-design-system.md. This test reads the
// source, so it catches the plain way of breaking the rule (a centred, capped
// box), not every possible one; a reading width around long text is a
// `max-w-prose` (or similar) without `mx-auto`, and is allowed.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';

const here = path.dirname(fileURLToPath(import.meta.url));
const src = path.resolve(here, '..', '..');

// The column itself, and the sign-in screens drawn outside it.
const ALLOWED = new Set(['pages/admin/AdminLayout.jsx', 'pages/admin/AdminAuthGuard.jsx']);

function jsxFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return jsxFiles(full);
    return /\.jsx$/.test(entry.name) && !/\.test\.jsx$/.test(entry.name) ? [full] : [];
  });
}

// Components that draw a box over the page (a dialog, a sheet, a pop-over)
// set their own width; this rule is about Pages, so their class lists are
// not read.
const OVERLAY_TAG = /(Dialog|Sheet|Popover|Drawer|Tooltip|DropdownMenu)\w*Content$/;

// A reading width around a block of long text, centred or not, is allowed:
// `max-w-prose` or a width in characters (`max-w-[65ch]`).
const READING_WIDTH = /^max-w-(prose|\[\d+ch\])$/;

// A class list that centres a box under a fixed width. `max-w-full` and a
// width worked out from the screen (`max-w-[calc(100vw…`) only stop a box
// running off a phone, so they are not a Page width.
// A breakpoint or state prefix (`md:`, `lg:`, `hover:`) is read through, so
// `md:mx-auto md:max-w-6xl` counts as well.
function centresUnderAWidth(classes) {
  const words = classes.split(/\s+/).map((word) => word.split(':').pop());
  return (
    words.includes('mx-auto') &&
    words.some(
      (word) =>
        /^max-w-/.test(word) &&
        !/^max-w-(full|none|\[calc\(100vw)/.test(word) &&
        !READING_WIDTH.test(word)
    )
  );
}

// The text of a `{…}` expression that starts at `open`, braces balanced.
function expressionAt(text, open) {
  let depth = 0;
  for (let i = open; i < text.length; i += 1) {
    if (text[i] === '{') depth += 1;
    else if (text[i] === '}') {
      depth -= 1;
      if (depth === 0) return text.slice(open + 1, i);
    }
  }
  return text.slice(open + 1);
}

// Every class list a file hands to `className`: a plain string, or the
// string pieces of an expression such as `cn('mx-auto', wide && 'max-w-6xl')`
// or a template literal, joined so that a centring split across two pieces
// is still seen. Each comes with the name of the element it is on.
function classLists(text) {
  const lists = [];
  for (const match of text.matchAll(/className=(?:"([^"]*)"|\{)/g)) {
    const value =
      match[1] ??
      [...expressionAt(text, match.index + match[0].length - 1).matchAll(/(['"`])([^'"`]*)\1/g)]
        .map((piece) => piece[2])
        .join(' ');
    const before = text.slice(0, match.index);
    const tag = before.slice(before.lastIndexOf('<') + 1).match(/^[\w.]+/)?.[0] ?? '';
    lists.push({ tag, value: value.replace(/\$\{[^}]*\}/g, ' ') });
  }
  return lists;
}

describe('admin Pages set no width of their own', () => {
  it('no admin file centres a box under a width, apart from the column itself', () => {
    const found = [];
    for (const folder of ['pages/admin', 'components/admin']) {
      for (const file of jsxFiles(path.join(src, folder))) {
        const name = path.relative(src, file).split(path.sep).join('/');
        if (ALLOWED.has(name)) continue;
        for (const { tag, value } of classLists(fs.readFileSync(file, 'utf8'))) {
          if (OVERLAY_TAG.test(tag)) continue;
          if (centresUnderAWidth(value)) found.push(`${name}: <${tag} className="${value}">`);
        }
      }
    }
    expect(found).toEqual([]);
  });

  it('knows the pattern it looks for', () => {
    expect(centresUnderAWidth('max-w-6xl mx-auto px-4 py-6')).toBe(true);
    expect(centresUnderAWidth('mx-auto w-[60vw] max-w-full')).toBe(false);
    expect(centresUnderAWidth('max-w-prose space-y-4')).toBe(false);
    expect(centresUnderAWidth('mx-auto max-w-prose')).toBe(false);
    expect(centresUnderAWidth('mx-auto max-w-[65ch]')).toBe(false);
    expect(centresUnderAWidth('md:mx-auto lg:max-w-6xl')).toBe(true);
  });

  it('reads class lists built with a helper or a template literal', () => {
    const text = [
      `<div className={cn('mx-auto max-w-6xl', extra)}>`,
      `<section className={cn('mx-auto', wide && 'max-w-5xl')}>`,
      '<main className={`mx-auto ${pad} max-w-4xl`}>',
      `<p className="text-sm">`,
    ].join('\n');
    const lists = classLists(text);
    expect(lists.map((list) => list.tag)).toEqual(['div', 'section', 'main', 'p']);
    expect(lists.filter((list) => centresUnderAWidth(list.value))).toHaveLength(3);
  });

  it('leaves a dialog’s own width alone', () => {
    const [list] = classLists(`<DialogContent className={cn('mx-auto max-w-2xl')}>`);
    expect(list.tag).toBe('DialogContent');
    expect(OVERLAY_TAG.test(list.tag)).toBe(true);
  });
});
