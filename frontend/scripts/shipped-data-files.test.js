// @vitest-environment node
/**
 * The build names only the data files it really has (see
 * shipped-data-files.mjs). The pages ask for a file only when it is named,
 * so a wrong answer here is either a 404 on every visit or a file that is
 * shipped and never read.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { shippedDataFiles } from './shipped-data-files.mjs';

const made = [];
function folder(files = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'shipped-data-'));
  made.push(dir);
  for (const [name, content] of Object.entries(files)) writeFileSync(join(dir, name), content);
  return dir;
}

afterEach(() => {
  while (made.length) rmSync(made.pop(), { recursive: true, force: true });
});

describe('shippedDataFiles', () => {
  it('names nothing when the folder is missing, as on a build whose data step was turned away', () => {
    expect(shippedDataFiles(join(tmpdir(), 'no-such-folder-shipped-data'))).toEqual([]);
  });

  it('names nothing for an empty folder', () => {
    expect(shippedDataFiles(folder())).toEqual([]);
  });

  it('names each file that holds a list, in alphabetical order', () => {
    const dir = folder({
      'speakerevents.json': JSON.stringify({ items: [{ id: 'a' }] }),
      'certifications.json': JSON.stringify({ items: [] }),
    });
    expect(shippedDataFiles(dir)).toEqual(['certifications', 'speakerevents']);
  });

  it('passes over a file a page could not use', () => {
    const dir = folder({
      'broken.json': '{ not json',
      'no-list.json': JSON.stringify({ rows: [] }),
      'null.json': 'null',
      'notes.txt': 'items',
      'Bad Name.json': JSON.stringify({ items: [] }),
      'good.json': JSON.stringify({ items: [] }),
    });
    expect(shippedDataFiles(dir)).toEqual(['good']);
  });
});
