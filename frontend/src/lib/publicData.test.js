// @vitest-environment node
/**
 * The build-time copy of a published list is asked for only when the build
 * shipped it.
 *
 * Until 2026-12-26 the About page and the speaking widget asked for
 * `/data/certifications.json` and `/data/speakerevents.json` on every visit,
 * and the live site answered 404 for both: the deploy's data step is turned
 * away before it can write them (issue #175). Nothing looked broken, because
 * each page falls back to the live list, so no test noticed. These do.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadStaticSnapshot, shippedDataFiles } from './publicData';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..');

function answer(body, { ok = true, contentType = 'application/json' } = {}) {
  return {
    ok,
    headers: { get: (name) => (name.toLowerCase() === 'content-type' ? contentType : null) },
    json: async () => body,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('shippedDataFiles', () => {
  it('reads the names the build wrote', () => {
    expect(shippedDataFiles('certifications,speakerevents')).toEqual([
      'certifications',
      'speakerevents',
    ]);
  });

  it('answers none when the build wrote nothing', () => {
    expect(shippedDataFiles('')).toEqual([]);
    expect(shippedDataFiles(undefined)).toEqual([]);
  });
});

describe('loadStaticSnapshot', () => {
  it('requests nothing when the build did not ship the file', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    expect(await loadStaticSnapshot('certifications', [])).toBeNull();
    expect(await loadStaticSnapshot('certifications', ['speakerevents'])).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('requests nothing by default in a build that names no files', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    expect(await loadStaticSnapshot('certifications')).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('answers the whole file, stamp included, when the build shipped it', async () => {
    const doc = { publishedAt: '2026-12-26T00:00:00.000Z', items: [{ id: 'a' }], meta: { x: 1 } };
    const fetchMock = vi.fn(async () => answer(doc));
    vi.stubGlobal('fetch', fetchMock);
    expect(await loadStaticSnapshot('certifications', ['certifications'])).toEqual(doc);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe('/data/certifications.json');
  });

  it('answers null for a file that does not answer, is not JSON, or holds no list', async () => {
    const shipped = ['certifications'];
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => answer({}, { ok: false }))
    );
    expect(await loadStaticSnapshot('certifications', shipped)).toBeNull();
    // What the site answers for a missing file: its 404 page, as HTML.
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => answer({ items: [] }, { contentType: 'text/html' }))
    );
    expect(await loadStaticSnapshot('certifications', shipped)).toBeNull();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => answer({ rows: [] }))
    );
    expect(await loadStaticSnapshot('certifications', shipped)).toBeNull();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('offline');
      })
    );
    expect(await loadStaticSnapshot('certifications', shipped)).toBeNull();
  });
});

describe('no other file asks for a build-time copy by its address', () => {
  /** Every source file that is not a test. */
  function sourceFiles(dir) {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) return sourceFiles(full);
      return /\.(js|jsx)$/.test(entry.name) && !/\.test\.(js|jsx)$/.test(entry.name) ? [full] : [];
    });
  }

  it('finds no line that builds a `/data/….json` address outside publicData.js', () => {
    // A line that names /data/ and .json, or joins something onto /data/.
    // Comment lines and imports (a module path, read at build time) are not
    // requests; an import written over several lines ends `} from '…'`.
    // This reads text, so an address put together from parts on
    // different lines would get past it; it is a tripwire, not a proof.
    const address = /\/data\/.*\.json|\/data\/['"`]?\s*\+|\/data\/\$\{/;
    const isCode = (line) => !/^\s*(\*|\/\/|\/\*|import\b|\}\s*from\b)/.test(line);
    const found = sourceFiles(SRC)
      .filter((file) =>
        readFileSync(file, 'utf8')
          .split('\n')
          .some((line) => isCode(line) && address.test(line))
      )
      .map((file) => relative(SRC, file).split('\\').join('/'));
    // A new page that reads a build-time copy calls loadStaticSnapshot(name),
    // which asks only for a file the build shipped.
    expect(found).toEqual(['lib/publicData.js']);
  });
});
