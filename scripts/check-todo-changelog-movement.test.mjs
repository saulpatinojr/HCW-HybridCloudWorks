// The gate for TODO.md's handling rule: an identifier may leave TODO.md only
// when CHANGELOG.md carries it. The pure function is tested here; the CLI
// wrapper is a thin git-show + file-read around it.
import { describe, it, expect } from 'vitest';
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
