/**
 * No two tracked files may have names that differ only by capital letters.
 *
 * Linux, which CI and the live site run on, treats `EvidenceDocs` and
 * `evidenceDocs` as two names. Windows and macOS treat them as one. Until
 * 2026-12-30 four folders under `frontend/src` held a component beside a
 * module of the same name in lower case (`EvidenceDocs.jsx` beside
 * `evidenceDocs.js`). An import that leaves the extension off, such as
 * `./EvidenceDocs`, is tried as `EvidenceDocs.js` before `EvidenceDocs.jsx`,
 * and on Windows that first try finds `evidenceDocs.js`: the wrong file. The
 * build stopped with `MISSING_EXPORT` and about fifteen admin test files failed
 * with "Element type is invalid", on the owner's computer only, so faults
 * reached CI before anyone saw them locally.
 *
 * Two shapes are refused:
 *
 *   1. Two paths that are the same once capitals are ignored, in a file name
 *      or in any folder on the way to it. Only one of them can exist in a
 *      Windows or macOS checkout.
 *   2. Two files in one folder whose names are the same once capitals and the
 *      extension are ignored, but are spelled differently, when both have an
 *      extension an import may leave off. That is the shape above.
 *
 * The fix is to give one of them a different word, not different capitals:
 * `evidenceDocsModel.js`, as the neighbouring `...Model.js` modules are named.
 */
import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Extensions an import may leave off, so the resolver tries each in turn. */
const IMPORTABLE = new Set(['.js', '.jsx', '.mjs', '.cjs', '.ts', '.tsx', '.mts', '.cts', '.json']);

/**
 * Groups that are known and left as they are. Each entry is the group's
 * lower-case key as the failure message prints it, with the reason it is
 * safe. Empty today: every group found on 2026-12-30 was renamed.
 */
const ALLOWED = [];

/** Every tracked file, from git, so ignored and generated trees are excluded. */
function trackedFiles() {
  return execFileSync('git', ['ls-files', '-z'], { cwd: repoRoot, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
    .split('\0')
    .filter(Boolean);
}

/** Adds one spelling under a lower-case key. */
function note(groups, key, spelling) {
  if (!groups.has(key)) groups.set(key, new Set());
  groups.get(key).add(spelling);
}

/** The groups with more than one spelling, as `{ key, paths }`, sorted. */
function clashes(groups) {
  return [...groups]
    .filter(([, spellings]) => spellings.size > 1)
    .map(([key, spellings]) => ({ key, paths: [...spellings].sort() }))
    .sort((a, b) => a.key.localeCompare(b.key));
}

/** Shape 1: files and folders that are one path once capitals are ignored. */
export function samePathClashes(paths) {
  const groups = new Map();
  for (const file of paths) {
    const parts = file.split('/');
    for (let i = 1; i <= parts.length; i += 1) {
      const prefix = parts.slice(0, i).join('/');
      note(groups, prefix.toLowerCase(), prefix);
    }
  }
  return clashes(groups);
}

/** Shape 2: importable files in one folder, one name apart from capitals and extension. */
export function sameImportClashes(paths) {
  const groups = new Map();
  const files = new Map();
  for (const file of paths) {
    const ext = path.posix.extname(file);
    if (!IMPORTABLE.has(ext)) continue;
    const bare = file.slice(0, -ext.length);
    const key = bare.toLowerCase();
    note(groups, key, bare);
    if (!files.has(key)) files.set(key, []);
    files.get(key).push(file);
  }
  return clashes(groups).map(({ key }) => ({ key, paths: files.get(key).sort() }));
}

/** The message a failing run prints: each group, then why and what to do. */
function report(found) {
  if (found.length === 0) return '';
  const lines = found.map(({ key, paths }) => `  ${key}\n${paths.map((p) => `    ${p}`).join('\n')}`);
  return [
    'These tracked files have names that differ only by capital letters:',
    ...lines,
    'Windows and macOS treat such names as one file, so the build and the tests',
    'break there while CI (Linux) stays green. Rename one of each group to a',
    'different word (for a module beside a component: `...Model.js`), with',
    '`git mv`, and update its imports.',
  ].join('\n');
}

const unlisted = (found) => found.filter(({ key }) => !ALLOWED.some((entry) => entry.key === key));

describe('no two tracked files differ only by capital letters', () => {
  const tracked = trackedFiles();

  it('reads the list of tracked files', () => {
    expect(tracked.length).toBeGreaterThan(1000);
    expect(tracked).toContain('scripts/no-case-only-file-names.test.mjs');
  });

  it('has no two paths that are the same once capitals are ignored', () => {
    expect(report(unlisted(samePathClashes(tracked)))).toBe('');
  });

  it('has no component beside a module of the same name in other capitals', () => {
    expect(report(unlisted(sameImportClashes(tracked)))).toBe('');
  });

  it('gives every allowed group a reason, and allows none that is gone', () => {
    const live = new Set([...samePathClashes(tracked), ...sameImportClashes(tracked)].map(({ key }) => key));
    for (const entry of ALLOWED) {
      expect(entry.reason, entry.key).toMatch(/\S/);
      expect(live.has(entry.key), `${entry.key} no longer clashes; take it off the list`).toBe(true);
    }
  });
});

describe('how the check reads a list of paths', () => {
  it('finds two files that differ only by capitals', () => {
    expect(samePathClashes(['pkg/Readme.md', 'pkg/README.md', 'pkg/other.md'])).toEqual([
      { key: 'pkg/readme.md', paths: ['pkg/README.md', 'pkg/Readme.md'] },
    ]);
  });

  it('finds two folders that differ only by capitals', () => {
    expect(samePathClashes(['pkg/Parts/a.js', 'pkg/parts/b.js'])).toEqual([
      { key: 'pkg/parts', paths: ['pkg/Parts', 'pkg/parts'] },
    ]);
  });

  it('finds a component beside a module of the same name in lower case', () => {
    expect(sameImportClashes(['ui/Panel.jsx', 'ui/panel.js', 'ui/panel.test.js'])).toEqual([
      { key: 'ui/panel', paths: ['ui/Panel.jsx', 'ui/panel.js'] },
    ]);
  });

  it('passes the same pair once the module has a word of its own', () => {
    expect(sameImportClashes(['ui/Panel.jsx', 'ui/panelModel.js', 'ui/panelModel.test.js'])).toEqual([]);
    expect(samePathClashes(['ui/Panel.jsx', 'ui/panelModel.js'])).toEqual([]);
  });

  it('passes one spelling with two extensions, and the same name in two folders', () => {
    expect(sameImportClashes(['ui/Panel.jsx', 'ui/Panel.json', 'lib/panel.js'])).toEqual([]);
  });

  it('passes a pair whose extensions no import leaves off', () => {
    expect(sameImportClashes(['docs/Notes.md', 'docs/notes.txt'])).toEqual([]);
  });

  it('names each group and says why in the message', () => {
    const text = report(sameImportClashes(['ui/Panel.jsx', 'ui/panel.js']));
    expect(text).toContain('ui/Panel.jsx');
    expect(text).toContain('ui/panel.js');
    expect(text).toContain('Windows and macOS');
  });
});
