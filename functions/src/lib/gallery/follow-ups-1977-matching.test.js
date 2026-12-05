/**
 * The matching follow-ups on #1977, after #2094:
 *   - a fragment after an address (`…png#x`) is the same file, so the
 *     database questions ask for `#` beside `?`;
 *   - the media route on ANY host is a use in the gallery list, so the
 *     page and older-record retention questions keep the file for it too;
 *   - a site path is matched as the PATH of a whole address, never merely
 *     somewhere inside it (a value whose own query string holds the path).
 *
 * The comparisons are read from the SQL text itself: `evaluate` turns one
 * generated comparison into a JavaScript test with Cosmos's meaning of
 * INDEX_OF, STARTSWITH and ENDSWITH, so what is checked is what the database
 * is sent.
 */
import { describe, expect, it, vi } from 'vitest';
import {
  COMPARE,
  IMAGE_HISTORY_ON_ANY_HOST_CLAUSE,
  SHOWN_IMAGE_ON_ANY_HOST_CLAUSE,
  pathOnAnyHost,
} from './cover-field.js';
import { withQueryStringStart } from './file-addresses.js';
import { OLDER_RECORD_QUERY, OLDER_RECORD_QUERY_STRING_QUERY, olderRecordUsesImage } from './legacy-blogs.js';
import { FILE_STILL_NAMED_QUERY, FILE_STILL_NAMED_QUERY_STRING_QUERY, pageStillNamesFile } from './usage.js';
import { newAddressFor } from './propagate.js';
import { parseStorageRef } from './storage-ref.js';

const URL_A = '/api/public/media/covers/image-gallery/uploads/example-a.png';

/**
 * One generated comparison on `v` and `@u` as a JavaScript function. Only
 * the forms cover-field.js writes are understood; anything else throws.
 */
function evaluate(sql) {
  const js = sql
    .replace(/INDEX_OF\(/g, 'idx(')
    .replace(/STARTSWITH\(/g, 'starts(')
    .replace(/ENDSWITH\(/g, 'ends(')
    .replace(/ AND /g, ' && ')
    .replace(/ OR /g, ' || ')
    .replace(/ = /g, ' === ')
    .replace(/@u/g, 'u');
  if (/[A-Z_]{3,}\(/.test(js)) throw new Error(`unread form in ${sql}`);
  const helpers = {
    idx: (s, t, from = 0) => (typeof s === 'string' ? s.indexOf(t, from) : undefined),
    starts: (s, t) => typeof s === 'string' && s.startsWith(t),
    ends: (s, t) => typeof s === 'string' && s.endsWith(t),
  };
  const fn = new Function('idx', 'starts', 'ends', 'v', 'u', `return Boolean(${js});`);
  return (v, u) => fn(helpers.idx, helpers.starts, helpers.ends, v, u);
}

describe('a site path is matched as the path of a whole address, on any host', () => {
  const onPath = evaluate(pathOnAnyHost('v'));
  const queryString = evaluate(COMPARE.queryString('v'));
  const onAnyHost = evaluate(COMPARE.onAnyHost('v'));

  it("matches the site's own origin and any other host, with a query string or a fragment", () => {
    for (const host of ['https://hybridcloudworks.com', 'https://api.example.com', 'https://other.example']) {
      expect(onPath(`${host}${URL_A}?v=2`, `${URL_A}?`), host).toBe(true);
      expect(queryString(`${host}${URL_A}?v=2`, `${URL_A}?`), host).toBe(true);
      expect(queryString(`${host}${URL_A}#x`, `${URL_A}#`), host).toBe(true);
      expect(onAnyHost(`${host}${URL_A}`, URL_A), host).toBe(true);
    }
    expect(queryString(`${URL_A}?v=2`, `${URL_A}?`)).toBe(true);
  });

  it("does not match a value whose own query string merely holds the path", () => {
    const tricky = `https://other.example/redirect?to=${URL_A}?v=2`;
    expect(queryString(tricky, `${URL_A}?`)).toBe(false);
    expect(onAnyHost(`https://other.example/x?u=${URL_A}`, URL_A)).toBe(false);
    // ...which the gallery list agrees with: the path names another file.
    expect(parseStorageRef(tricky)).toBeNull();
  });

  it('does not match a value with no scheme, no path, or not a string', () => {
    expect(onPath('https://host.example', `${URL_A}?`)).toBe(false);
    expect(onPath(`ab${URL_A}?`, `${URL_A}?`)).toBe(false);
    expect(onPath(undefined, `${URL_A}?`)).toBe(false);
    expect(onAnyHost(`https://host.example${URL_A}.bak`, URL_A)).toBe(false);
  });

  it('a whole address is never read as a site path', () => {
    expect(onAnyHost(`https://host.example${URL_A}`, `https://host.example${URL_A}`)).toBe(false);
    expect(queryString(`https://evil.example/https://host.example${URL_A}?`, `https://host.example${URL_A}?`)).toBe(
      false
    );
  });
});

describe('a fragment after the address is the same file (#1977)', () => {
  it('is read as the same file in code', () => {
    expect(parseStorageRef(`${URL_A}#x`)).toEqual(parseStorageRef(URL_A));
  });

  it('asks every "starts with" question with "#" as well as "?"', () => {
    expect(withQueryStringStart([URL_A])).toEqual([`${URL_A}?`, `${URL_A}#`]);
  });

  it('keeps the file while a page names it with a fragment', async () => {
    const stored = `${URL_A}#top`;
    const store = {
      queryDocs: vi.fn(async (_c, query, params) => {
        const u = params.find((p) => p.name === '@u').value;
        if (query !== FILE_STILL_NAMED_QUERY_STRING_QUERY) return [];
        return stored.startsWith(u) ? [{ id: 'page-1' }] : [];
      }),
    };
    expect(await pageStillNamesFile(store, [URL_A])).toBe(true);
  });

  it('keeps the fragment when a replace moves the page', () => {
    expect(newAddressFor(`${URL_A}#top`, '/api/public/media/covers/b.png')).toBe('/api/public/media/covers/b.png#top');
    expect(newAddressFor(`${URL_A}?v=2#top`, '/api/public/media/covers/b.png')).toBe(
      '/api/public/media/covers/b.png?v=2#top'
    );
  });
});

describe('the media route on any host keeps the file, as the gallery list counts it (#1977)', () => {
  const foreign = `https://other.example${URL_A}`;

  it('the gallery list counts it as a use', () => {
    expect(parseStorageRef(foreign)).toEqual(parseStorageRef(URL_A));
  });

  it('the page question reads every shown image and every history slot on any host', () => {
    expect(FILE_STILL_NAMED_QUERY).toContain(SHOWN_IMAGE_ON_ANY_HOST_CLAUSE);
    expect(FILE_STILL_NAMED_QUERY).toContain(IMAGE_HISTORY_ON_ANY_HOST_CLAUSE);
    for (const value of ['c["heroImageUrl"]', 'c["Cover Image"].downloadURL', 's.v', 'x', 'h']) {
      expect(SHOWN_IMAGE_ON_ANY_HOST_CLAUSE + IMAGE_HISTORY_ON_ANY_HOST_CLAUSE).toContain(COMPARE.onAnyHost(value));
    }
  });

  it('the older-record questions read the plain address fields on any host too', () => {
    expect(OLDER_RECORD_QUERY).toContain(SHOWN_IMAGE_ON_ANY_HOST_CLAUSE);
    for (const field of ['imageUrl', 'ImageUrl', 'thumbnail', 'coverImageUrl']) {
      expect(OLDER_RECORD_QUERY).toContain(COMPARE.onAnyHost(`c.${field}`));
      expect(OLDER_RECORD_QUERY_STRING_QUERY).toContain(COMPARE.queryString(`c.${field}`));
    }
  });

  it('keeps the file for a page and for an older record on a foreign host', async () => {
    const onAnyHost = evaluate(COMPARE.onAnyHost('v'));
    const storeFor = (container, exactQuery) => ({
      queryDocs: vi.fn(async (c, query, params) => {
        const u = params.find((p) => p.name === '@u').value;
        return c === container && query === exactQuery && onAnyHost(foreign, u) ? [{ id: 'r-1' }] : [];
      }),
    });
    expect(await pageStillNamesFile(storeFor('content', FILE_STILL_NAMED_QUERY), [URL_A])).toBe(true);
    expect(await olderRecordUsesImage(storeFor('blogs', OLDER_RECORD_QUERY), [URL_A])).toBe(true);
  });

  it('no longer uses a bare CONTAINS on a site path anywhere', () => {
    for (const query of [FILE_STILL_NAMED_QUERY, FILE_STILL_NAMED_QUERY_STRING_QUERY, OLDER_RECORD_QUERY_STRING_QUERY]) {
      expect(query).not.toMatch(/(^|[^_])CONTAINS\([^@]/);
    }
  });
});
