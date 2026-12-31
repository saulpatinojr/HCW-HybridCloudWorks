// @vitest-environment node
/**
 * No page of the site, the admin included, asks the content list for the older
 * `blogs` store (ADR 0064): it still holds copies of articles the owner took
 * down, and the server answers it with an empty list.
 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const ASKS_FOR_BLOGS = /source:\s*['"`]blogs['"`]|source=blogs/;

/** The site's own source files, tests left out, as paths under src. */
const siteFiles = readdirSync(SRC, { recursive: true })
  .map((name) => String(name).replaceAll('\\', '/'))
  .filter((name) => /\.jsx?$/.test(name) && !name.includes('.test.'));

describe('the pages of the site', () => {
  it('never ask the content list for the older store', () => {
    expect(siteFiles).toContain('hooks/useFrameworkData.js');
    expect(siteFiles).toContain('pages/admin/LivePagesPage.jsx');
    const asking = siteFiles.filter((name) =>
      ASKS_FOR_BLOGS.test(readFileSync(path.join(SRC, name), 'utf8'))
    );
    expect(asking).toEqual([]);
  });
});
