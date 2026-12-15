/**
 * The check that no draft article sits anywhere in docs/ (#2177). The why
 * is in scripts/check-docs-drafts.mjs, which ci.yml also runs on its own on
 * every pull request.
 */
import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ALLOWED, findDraftShaped, listDocsMarkdown, opensLikeDraft, readUnder } from './check-docs-drafts.mjs';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
const draft = '---\ntitle: An example draft\ndate: 2026-04-01\ntrack: how-to\n---\n\nBody.\n';

describe('opensLikeDraft', () => {
  it('flags a promoted draft, also with Windows line endings and a byte-order mark', () => {
    expect(opensLikeDraft(draft)).toBe(true);
    expect(opensLikeDraft(draft.replace(/\n/g, '\r\n'))).toBe(true);
    expect(opensLikeDraft(`﻿${draft}`)).toBe(true);
  });

  it('leaves a page that opens with a heading, or front matter without both lines', () => {
    expect(opensLikeDraft('# A heading\n\ntitle: x\ntrack: y\n')).toBe(false);
    expect(opensLikeDraft('---\ntitle: A page\n---\nText.\n')).toBe(false);
    expect(opensLikeDraft('---\ntrack: how-to\n---\nText.\n')).toBe(false);
  });

  it('flags front matter that does not close within what was read, whatever lines come first', () => {
    expect(opensLikeDraft(`---\ntitle: A page\n${'note: x\n'.repeat(10000)}`)).toBe(true);
    expect(opensLikeDraft(`---\n${'note: x\n'.repeat(10000)}`)).toBe(true);
    expect(opensLikeDraft('# Heading\n\n---\n\nText.\n')).toBe(false);
  });
});

describe('findDraftShaped', () => {
  const texts = { 'docs/runbooks/Landing zones.md': draft, 'docs/index.md': '# Home\n', [ALLOWED[0]]: draft };
  const read = (file) => texts[file] ?? null;

  it('names a plain-named draft in any folder, and passes the allowed sample and ordinary pages', () => {
    expect(findDraftShaped(Object.keys(texts), read)).toEqual(['docs/runbooks/Landing zones.md']);
  });

  it('skips a file it cannot read', () => {
    expect(findDraftShaped(['docs/gone.md'], read)).toEqual([]);
  });
});

describe('readUnder', () => {
  it('reads an ordinary file but never follows a symbolic link', () => {
    const root = mkdtempSync(join(tmpdir(), 'docs-drafts-'));
    try {
      writeFileSync(join(root, 'outside.md'), draft);
      writeFileSync(join(root, 'page.md'), draft);
      symlinkSync(join(root, 'outside.md'), join(root, 'link.md'));
      const read = readUnder(root);
      expect(read('page.md')).toBe(draft);
      expect(read('link.md')).toBeNull();
      expect(read('missing.md')).toBeNull();
      // A file far over the read limit is still checked, by its start.
      writeFileSync(join(root, 'large.md'), draft + 'x'.repeat(2 * 1024 * 1024));
      expect(opensLikeDraft(read('large.md'))).toBe(true);
      // title: and track: pushed past the part that is read: still flagged.
      writeFileSync(join(root, 'late.md'), `---\n${'note: x\n'.repeat(20000)}title: Late\ntrack: how-to\n---\nBody.\n`);
      expect(opensLikeDraft(read('late.md'))).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('the repository', () => {
  it('has no draft-shaped file under docs/, and the allowed sample still exists and still looks like one', () => {
    const files = listDocsMarkdown();
    expect(files).toContain(ALLOWED[0]);
    expect(opensLikeDraft(readUnder()(ALLOWED[0]))).toBe(true);
    expect(findDraftShaped(files, readUnder())).toEqual([]);
  });

  it('runs when invoked directly, as ci.yml invokes it, and says what it checked', () => {
    const run = spawnSync(process.execPath, ['check-docs-drafts.mjs'], { cwd: join(REPO, 'scripts'), encoding: 'utf8' });
    expect(run.status, run.stderr).toBe(0);
    expect(run.stdout).toMatch(/No markdown file under docs\/ opens like a draft article; \d+ files read\./);
  });

  it('ci.yml runs the check on every pull request, outside the path filter', () => {
    const ci = readFileSync(join(REPO, '.github', 'workflows', 'ci.yml'), 'utf8');
    const at = ci.indexOf('run: node check-docs-drafts.mjs');
    expect(at, 'no ci.yml step runs `node check-docs-drafts.mjs`').toBeGreaterThan(-1);
    const step = ci.slice(ci.lastIndexOf('- name:', at), at);
    expect(step).toMatch(/if: matrix\.name == 'scripts \(operations\)'/);
    expect(step).not.toMatch(/matrix\.relevant/);
  });
});
