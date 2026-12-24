/**
 * Nothing in the shipped data still renders as a broken image (#518).
 *
 * `frontend/data/content-manifest.json` carries 28 distinct URLs into
 * `hybridcloudworks-61e8d.appspot.com`, a Firebase Storage bucket that was
 * decommissioned with the migration to Azure. Every one of those addresses
 * returns 404 (checked 2026-09-12).
 *
 * The files were copied to Azure first, so an address in a public folder is
 * read from its copy there (legacyImageUrl.js). Checked 2026-12-24: 21 of the
 * 28 open. The rest are left out, or hidden when they fail to load.
 *
 * The rows still hold the old addresses, so this asserts what matters whatever
 * the data holds: none of them reaches an `<img>` as it is.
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
const deadUrls = [...new Set(manifest.match(RETIRED_BUCKET_URL) ?? [])];

describe('the retired Firebase Storage bucket', () => {
  it('is still referenced by the manifest — this test exists because it is', () => {
    // If this ever reaches zero the data has been cleaned up, which is welcome.
    // Relax it to `toBeGreaterThanOrEqual(0)` then; do not delete the file,
    // because the normalizer is what keeps a restored backup harmless.
    expect(deadUrls.length).toBeGreaterThan(0);
  });

  it('renders none of them as it is: each is read from Azure, or left out', () => {
    const shown = deadUrls.map(normalizePublicImageUrl).filter(Boolean);
    expect(shown.length).toBeGreaterThan(0);
    expect(shown.filter((url) => !url.startsWith('/api/public/media/covers/'))).toEqual([]);
  });

  it('names the bucket that is gone, so the next reader can check for themselves', () => {
    expect(manifest).toContain('hybridcloudworks-61e8d.appspot.com');
  });

  // The narrowing above is the point of this case: a Google API that is not the
  // dead bucket must not be swept in and then required to normalize to absent.
  it('does not claim an unrelated Google API URL is a dead image', () => {
    const fonts = 'https://fonts.googleapis.com/css2?family=Roboto';
    expect(fonts.match(RETIRED_BUCKET_URL)).toBeNull();
    expect(normalizePublicImageUrl(fonts)).toBe(fonts);
  });
});
