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

// A class list that centres a box under a fixed width. `max-w-full` and a
// width worked out from the screen (`max-w-[calc(100vw…`) only stop a box
// running off a phone, so they are not a Page width.
function centresUnderAWidth(classes) {
  const words = classes.split(/\s+/);
  return (
    words.includes('mx-auto') &&
    words.some((word) => /^max-w-/.test(word) && !/^max-w-(full|none|\[calc\(100vw)/.test(word))
  );
}

describe('admin Pages set no width of their own', () => {
  it('no admin file centres a box under a width, apart from the column itself', () => {
    const found = [];
    for (const folder of ['pages/admin', 'components/admin']) {
      for (const file of jsxFiles(path.join(src, folder))) {
        const name = path.relative(src, file).split(path.sep).join('/');
        if (ALLOWED.has(name)) continue;
        const text = fs.readFileSync(file, 'utf8');
        for (const match of text.matchAll(/className=(?:"([^"]*)"|\{`([^`]*)`\})/g)) {
          if (centresUnderAWidth(match[1] ?? match[2])) found.push(`${name}: ${match[0]}`);
        }
      }
    }
    expect(found).toEqual([]);
  });

  it('knows the pattern it looks for', () => {
    expect(centresUnderAWidth('max-w-6xl mx-auto px-4 py-6')).toBe(true);
    expect(centresUnderAWidth('mx-auto w-[60vw] max-w-full')).toBe(false);
    expect(centresUnderAWidth('max-w-prose space-y-4')).toBe(false);
  });
});
