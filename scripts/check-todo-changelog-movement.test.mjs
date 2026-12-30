// The gate for TODO.md's handling rule: an identifier may leave TODO.md only
// when CHANGELOG.md carries it. The pure function is tested here; the CLI
// wrapper is a thin git-show + file-read around it.
import { describe, it, expect } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  extractIds,
  findUnrecordedRemovals,
  recordedText,
} from './check-todo-changelog-movement.mjs';

describe('extractIds', () => {
  it('finds T-identifiers wherever they appear', () => {
    expect(extractIds('closes T-519 and `T-726`; see T-519 again')).toEqual(
      new Set(['T-519', 'T-726'])
    );
  });

  it('does not match lookalikes', () => {
    expect(extractIds('CT-100, T-, T100, t-100')).toEqual(new Set());
  });
});

describe('findUnrecordedRemovals', () => {
  const base = 'open: T-518 T-519 T-719';

  it('passes when a removed id is recorded in the changelog', () => {
    expect(
      findUnrecordedRemovals(base, 'open: T-518 T-719', 'closed T-519 (#315)')
    ).toEqual([]);
  });

  it('flags a removed id the changelog does not carry', () => {
    expect(
      findUnrecordedRemovals(base, 'open: T-518 T-719', 'unrelated entry')
    ).toEqual(['T-519']);
  });

  it('passes when the id merely moved or renumbered within TODO.md', () => {
    expect(
      findUnrecordedRemovals(base, 'reordered: T-719 T-519 T-518', '')
    ).toEqual([]);
  });

  it('flags multiple unrecorded removals, sorted', () => {
    expect(
      findUnrecordedRemovals(base, 'open: T-518', 'mentions nothing relevant')
    ).toEqual(['T-519', 'T-719']);
  });

  it('an id recorded by an earlier entry still passes — the changelog only grows', () => {
    expect(
      findUnrecordedRemovals(base, 'open: T-518 T-719', 'old entry: T-519 closed long ago')
    ).toEqual([]);
  });
});

describe('recordedText', () => {
  it('reads CHANGELOG.md and the entries waiting in changelog.d/, but not its README', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'hcw-todo-gate-'));
    try {
      writeFileSync(path.join(root, 'CHANGELOG.md'), 'closed T-100\n');
      expect(extractIds(recordedText(root))).toEqual(new Set(['T-100']));
      mkdirSync(path.join(root, 'changelog.d'));
      writeFileSync(path.join(root, 'changelog.d', 'close-item.fixed.md'), '- **T-200 closed.**\n');
      writeFileSync(path.join(root, 'changelog.d', 'README.md'), 'An example names T-300.\n');
      expect(extractIds(recordedText(root))).toEqual(new Set(['T-100', 'T-200']));
      expect(findUnrecordedRemovals('T-200 T-300', '', recordedText(root))).toEqual(['T-300']);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

// The gate as the workflow starts it. On a pull request the checkout is GitHub's test merge (the branch
// joined with main), and the gate compares with the commit that merge was built on, not with the base the
// event names, which can be a commit behind (lib/changelog/base-ref.mjs).
describe('the gate with --base test-merge', () => {
  const SCRIPT = path.join(import.meta.dirname, 'check-todo-changelog-movement.mjs');

  /** main, then main moved on by another pull request, then the branch merged into it: what GitHub checks out. */
  function testMerge(change) {
    const root = mkdtempSync(path.join(tmpdir(), 'hcw-todo-merge-'));
    const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    const write = (name, text) => writeFileSync(path.join(root, name), text);
    const commit = (message) => {
      git('add', '-A');
      git('commit', '-q', '-m', message);
    };
    git('init', '-q', '-b', 'main');
    git('config', 'user.name', 'Fixture');
    git('config', 'user.email', 'fixture@example.com');
    git('config', 'core.autocrlf', 'false');
    git('config', 'commit.gpgsign', 'false');
    write('TODO.md', 'open: T-1\n\nopen: T-2\n\nopen: T-3\n');
    write('CHANGELOG.md', '# CHANGELOG\n');
    mkdirSync(path.join(root, 'changelog.d'));
    write('changelog.d/README.md', '# How\n');
    commit('base');
    const eventBase = git('rev-parse', 'HEAD').trim();
    git('checkout', '-q', '-b', 'work');
    change(write);
    commit('the pull request');
    git('checkout', '-q', 'main');
    // Another pull request closes T-3 the old way and merges first.
    write('TODO.md', 'open: T-1\n\nopen: T-2\n');
    write('other.txt', 'closed T-3, recorded elsewhere\n');
    commit('another pull request');
    git('checkout', '-q', '--detach', 'main');
    git('merge', '-q', '--no-ff', '-m', 'Merge work into main', 'work');
    return { root, eventBase };
  }
  const gate = (root, base) => spawnSync(process.execPath, [SCRIPT, '--base', base], { cwd: root, encoding: 'utf8' });
  const roots = [];
  const made = (change) => {
    const result = testMerge(change);
    roots.push(result.root);
    return result;
  };
  const cleanUp = () => roots.splice(0).forEach((root) => rmSync(root, { recursive: true, force: true }));

  it('passes a removal recorded in an entry file, and is not misled by what another pull request removed', () => {
    try {
      const { root, eventBase } = made((write) => {
        write('TODO.md', 'open: T-2\n\nopen: T-3\n');
        write('changelog.d/close-item.fixed.md', '- **T-1 closed.**\n');
      });
      const result = gate(root, 'test-merge');
      expect(result.status, result.stderr).toBe(0);
      // With the base the event names, the other pull request's T-3 is blamed on this one.
      const stale = gate(root, eventBase);
      expect(stale.status).toBe(1);
      expect(stale.stderr).toContain('T-3');
    } finally {
      cleanUp();
    }
  });

  it('fails a removal this pull request did not record', () => {
    try {
      const { root } = made((write) => write('TODO.md', 'open: T-2\n\nopen: T-3\n'));
      const result = gate(root, 'test-merge');
      expect(result.status).toBe(1);
      expect(result.stderr).toContain('These identifiers left TODO.md without a changelog entry: T-1\n');
    } finally {
      cleanUp();
    }
  });

  it('exits 2 when the checked-out commit is not a merge of two', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'hcw-todo-plain-'));
    try {
      const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
      git('init', '-q', '-b', 'main');
      git('config', 'user.name', 'Fixture');
      git('config', 'user.email', 'fixture@example.com');
      git('config', 'commit.gpgsign', 'false');
      writeFileSync(path.join(root, 'TODO.md'), 'open: T-1\n');
      writeFileSync(path.join(root, 'CHANGELOG.md'), '# CHANGELOG\n');
      git('add', '-A');
      git('commit', '-q', '-m', 'base');
      const result = gate(root, 'test-merge');
      expect(result.status).toBe(2);
      expect(result.stderr).toContain("needs the checked-out commit to be GitHub's test merge");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
