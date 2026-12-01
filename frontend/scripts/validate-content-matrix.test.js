/**
 * Runs the two page-contract checks that `npm run code:quality` runs, inside
 * the unit suite, so CI runs them too.
 *
 * Until #1952 nothing in CI ran `validate:content-matrix` or
 * `validate:providers`; they ran only when someone typed `code:quality` by
 * hand. The content-matrix check had been failing on correct code for that
 * reason: App.jsx's code pages moved behind one generic dispatcher and the
 * check still looked for the old per-provider spelling. A test here turns the
 * same drift into a red pull request instead of a surprise weeks later.
 */
import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const { checkProviderFiles, checkAppRoutes } = require('./validate-content-matrix.cjs');
const APP = readFileSync(join(HERE, '..', 'src', 'App.jsx'), 'utf8');

describe('validate-content-matrix', () => {
  it('finds every provider page the matrix lists', () => {
    expect(checkProviderFiles()).toEqual([]);
  });

  it('finds every route and code-page contract in App.jsx', () => {
    expect(checkAppRoutes()).toEqual([]);
  });

  it('fails when a provider is dropped from CODE_PAGES', () => {
    const without = APP.replace(/\n\s*github:\s*<GitHubCodePage \/>,/, '');
    expect(without).not.toBe(APP);
    expect(checkAppRoutes(without)).toEqual([
      'Missing App route/dispatch contract: GitHub code page in CODE_PAGES',
    ]);
  });

  it('does not accept a github key that sits outside CODE_PAGES', () => {
    const moved = APP.replace(/\n\s*github:\s*<GitHubCodePage \/>,/, '').concat(
      '\nconst OTHER = { github: <GitHubCodePage /> };\n'
    );
    expect(checkAppRoutes(moved)).toContain(
      'Missing App route/dispatch contract: GitHub code page in CODE_PAGES'
    );
  });

  it('fails when the code dispatcher stops showing a piece as section="code"', () => {
    const changed = APP.replace(
      '<BlogDetailTemplate provider={provider} section="code" />',
      '<BlogDetailTemplate provider={provider} section="blog" />'
    );
    expect(changed).not.toBe(APP);
    expect(checkAppRoutes(changed)).toEqual([
      'Missing App route/dispatch contract: Code detail dispatcher',
    ]);
  });

  it('fails when the code dispatcher stops reading CODE_PAGES', () => {
    // The map and the dispatcher can both be right and still not be joined:
    // with another map here, /github/code answers "not found" (#1952).
    const changed = APP.replace(
      'pageFor(CODE_PAGES, provider)',
      'pageFor(FRAMEWORK_PAGES, provider)'
    );
    expect(changed).not.toBe(APP);
    expect(checkAppRoutes(changed)).toEqual([
      'Missing App route/dispatch contract: Code dispatcher reads CODE_PAGES',
    ]);
  });
});

describe('validate-provider-pages', () => {
  // 30 seconds, stated here: the check runs as a second Node process, and
  // starting one took 6.2 seconds on a busy computer, past the 5 second
  // default that a plain `npm test` uses (CI's own script already allows 30).
  it('passes on the pages as they are', { timeout: 30_000 }, () => {
    const run = spawnSync(process.execPath, [join(HERE, 'validate-provider-pages.js')], {
      encoding: 'utf8',
    });
    expect(run.stderr).toBe('');
    expect(run.status).toBe(0);
  });
});
