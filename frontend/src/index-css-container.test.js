// @vitest-environment node
/**
 * Guards #1975: `max-w-2xl` means 672px (42rem), as Tailwind defines it.
 *
 * Tailwind 4 reads the `--container-*` theme sizes for the `max-w-*` classes
 * and the `@*` container queries. `src/index.css` once set
 * `--container-2xl: 1400px`, a page-container width carried over from
 * Tailwind 3, and every `max-w-2xl` on the site (admin dialogs, notices,
 * paragraphs on public pages) quietly became 1400px wide. The page container
 * (`.container`) takes its widths from the breakpoints, not from these sizes,
 * so nothing here needs them.
 *
 * Two checks: the stylesheet sets no `--container-*` size, and Tailwind,
 * compiling the real stylesheet, gives `max-w-2xl` its own 42rem.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { compile } from 'tailwindcss';

const SRC = resolve(process.cwd(), 'src');
const MODULES = resolve(process.cwd(), 'node_modules');
const RAW = readFileSync(resolve(SRC, 'index.css'), 'utf8');
const CSS = RAW.replace(/\/\*[\s\S]*?\*\//g, '');
const require = createRequire(resolve(process.cwd(), 'package.json'));

// The stylesheet's own imports, found the way the build finds them: a
// relative path from the importing file, a package by its `style` entry.
const STYLE_ENTRIES = {
  tailwindcss: 'tailwindcss/index.css',
  'tw-animate-css': 'tw-animate-css/dist/tw-animate.css',
};

function loadStylesheet(id, base) {
  const path = id.startsWith('.') ? resolve(base, id) : resolve(MODULES, STYLE_ENTRIES[id] ?? id);
  return { path, base: dirname(path), content: readFileSync(path, 'utf8') };
}

function loadModule(id, base) {
  return { path: id, base, module: require(id) };
}

describe('index.css leaves the container sizes as Tailwind defines them (#1975)', () => {
  it('sets no --container-* size', () => {
    expect(CSS).not.toMatch(/--container-[\w-]+\s*:/);
  });

  it('compiles max-w-2xl to 42rem (672px) and sm:max-w-2xl the same', async () => {
    const compiler = await compile(RAW, { base: SRC, loadStylesheet, loadModule });
    const out = compiler.build(['max-w-2xl', 'sm:max-w-2xl']);
    const width = out.match(/\.max-w-2xl\s*\{\s*max-width:\s*var\(--container-2xl\)/);
    const size = out.match(/--container-2xl:\s*([^;]+);/);
    expect(width).not.toBeNull();
    expect(size?.[1].trim()).toBe('42rem');
    expect(out).toMatch(/\.sm\\:max-w-2xl\s*\{[\s\S]*?max-width:\s*var\(--container-2xl\)/);
  });
});
