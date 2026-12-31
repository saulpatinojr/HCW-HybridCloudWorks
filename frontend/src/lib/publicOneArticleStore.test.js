// @vitest-environment node
/**
 * No page a visitor can open asks for the older `blogs` store (ADR 0064): it
 * still holds copies of articles the owner took down. The admin pages may
 * still name it, so they are left out of the search.
 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const ASKS_FOR_BLOGS = /source:\s*['"`]blogs['"`]|source=blogs/;

/** The site's own source files, tests and admin code left out, as paths under src. */
const publicFiles = readdirSync(SRC, { recursive: true })
  .map((name) => String(name).replaceAll('\\', '/'))
  .filter((name) => /\.jsx?$/.test(name) && !name.includes('.test.'))
  .filter((name) => !/(^|\/)admin\//.test(name));

describe('the pages a visitor can open', () => {
  it('never ask the content list for the older store', () => {
    expect(publicFiles).toContain('hooks/useFrameworkData.js');
    const asking = publicFiles.filter((name) =>
      ASKS_FOR_BLOGS.test(readFileSync(path.join(SRC, name), 'utf8'))
    );
    expect(asking).toEqual([]);
  });
});
