/**
 * Nothing in the shipped data still renders as a broken image (#518).
 *
 * `frontend/data/content-manifest.json` carried 28 distinct URLs into
 * `hybridcloudworks-61e8d.appspot.com`, a Firebase Storage bucket that was
 * decommissioned with the migration to Azure. Every one of those addresses
 * returns 404 (checked 2026-09-12). They left with the articles the owner
 * took down on 2026-12-30.
 *
 * The files were copied to Azure first, so an address in a public folder is
 * read from its copy there (legacyImageUrl.js). Checked 2026-12-24: 21 of the
 * 28 open. The rest are left out, or hidden when they fail to load.
 *
 * A record in the database, or a restored backup, can still hold one, so this
 * asserts what matters whatever the data holds: none of them reaches an
 * `<img>` as it is. Two examples keep the check from being empty while the
 * manifest has none.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { normalizePublicImageUrl } from '@/lib/blogUtils';

const manifest = readFileSync(join(process.cwd(), 'data', 'content-manifest.json'), 'utf8');

/**
 * Every distinct URL into the retired bucket that the shipped manifest still
 * references.
 *
 * The two storage hosts by name, not `*.googleapis.com`. A broader match would
 * sweep in any other Google API that ever appears in content —
 * `fonts.googleapis.com`, say — and then demand it normalize to absent, which
 * is the opposite of correct for a URL that resolves perfectly well.
 */
const RETIRED_BUCKET_URL = /https?:\/\/(?:storage|firebasestorage)\.googleapis\.com\/[^"]+/gi;
const BUCKET = 'https://firebasestorage.googleapis.com/v0/b/hybridcloudworks-61e8d.appspot.com/o';
const EXAMPLES = [
  `${BUCKET}/covers%2Fexample-hero.png?alt=media`,
  `${BUCKET}/articles%2Fmanual%2Fexample-hero.png?alt=media`,
];
const deadUrls = [...new Set([...EXAMPLES, ...(manifest.match(RETIRED_BUCKET_URL) ?? [])])];

describe('the retired Firebase Storage bucket', () => {
  it('is recognised by its two host names', () => {
    expect(EXAMPLES.join('"').match(RETIRED_BUCKET_URL)).toEqual(EXAMPLES);
  });

  it('renders none of them as it is: each is read from Azure, or left out', () => {
    const shown = deadUrls.map(normalizePublicImageUrl).filter(Boolean);
    expect(shown.length).toBeGreaterThan(0);
    expect(shown.filter((url) => !url.startsWith('/api/public/media/covers/'))).toEqual([]);
  });

  // The narrowing above is the point of this case: a Google API that is not the
  // dead bucket must not be swept in and then required to normalize to absent.
  it('does not claim an unrelated Google API URL is a dead image', () => {
    const fonts = 'https://fonts.googleapis.com/css2?family=Roboto';
    expect(fonts.match(RETIRED_BUCKET_URL)).toBeNull();
    expect(normalizePublicImageUrl(fonts)).toBe(fonts);
  });
});
