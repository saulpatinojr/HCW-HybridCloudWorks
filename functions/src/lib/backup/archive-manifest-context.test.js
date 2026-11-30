/**
 * archive-manifest-context.test.js — moving the archive to its Archive tier
 * logs through the Functions host's real InvocationContext without throwing
 * (#1963).
 *
 * The archive job hands the worker `log: context` (content-archive-http.js).
 * The tiering summary used to pick `log.warn` or `log.log` off that object and
 * call it on its own, which throws on the real context because its log methods
 * read private state. These tests build the real context from the installed
 * package, since a plain `{ log: vi.fn() }` cannot show the fault.
 */
import { describe, it, expect } from 'vitest';
import { InvocationContext } from '@azure/functions';
import { moveToArchiveTier } from './archive-manifest.js';
import { ARCHIVE_TIER, archiveNames } from './archive-run-notes.js';

const YEAR = 2026;

const realContext = (lines) =>
  new InvocationContext({
    invocationId: 'inv-example',
    functionName: 'contentArchive',
    logHandler: (level, ...args) => lines.push([level, ...args]),
  });

/** An archive container holding the listed files at the Cool tier; `failOn` refuses one move. */
function archiveBlobs({ failOn = null } = {}) {
  const prefix = archiveNames(YEAR).dataPrefix;
  const names = [`${prefix}blogs.ndjson.gz`, `${prefix}newsletters.ndjson.gz`];
  const tiers = new Map(names.map((name) => [name, 'Cool']));
  return {
    tiers,
    readJson: async (name) => (name === archiveNames(YEAR).manifest ? { files: names.map((n) => ({ name: n })) } : null),
    listDetails: async () => [...tiers].map(([name, tier]) => ({ name, tier })),
    setTier: async (name, tier) => {
      if (name === failOn) throw Object.assign(new Error('refused'), { code: 'EXAMPLE' });
      tiers.set(name, tier);
    },
    names,
  };
}

describe('the archive tier summary, with the host’s real invocation context', () => {
  it('proves the fault this guards against: the context’s `warn`, taken off it, throws', () => {
    const detached = realContext([]).warn;
    expect(() => detached('x')).toThrow();
  });

  it('every file moved: one information line, and nothing throws', async () => {
    const lines = [];
    const blobs = archiveBlobs();
    const result = await moveToArchiveTier({ archiveBlobs: blobs, log: realContext(lines) }, { year: YEAR });
    expect(result).toMatchObject({ files: 2, moved: 2, failed: 0, missing: 0 });
    expect([...blobs.tiers.values()]).toEqual([ARCHIVE_TIER, ARCHIVE_TIER]);
    expect(lines).toHaveLength(1);
    expect(lines[0][0]).toBe('information');
    expect(lines[0][1]).toContain('2 moved');
  });

  it('a file that could not be moved: one warning line, and nothing throws', async () => {
    const lines = [];
    const blobs = archiveBlobs();
    const failing = archiveBlobs({ failOn: blobs.names[1] });
    const result = await moveToArchiveTier({ archiveBlobs: failing, log: realContext(lines) }, { year: YEAR });
    expect(result).toMatchObject({ moved: 1, failed: 1 });
    expect(lines).toHaveLength(1);
    expect(lines[0][0]).toBe('warning');
    expect(lines[0][1]).toContain('1 failed');
  });
});
