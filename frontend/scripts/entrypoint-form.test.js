/**
 * The website's build scripts decide "was I started directly?" with
 * import.meta.main, Node's own answer. Comparing the script's address with
 * process.argv[1] by hand failed on a Windows path, on a path with a space and
 * through a symbolic link: each time the script took itself for an imported
 * module, ran nothing and ended with exit 0, so a build step that prerenders
 * or checks the bundle would pass having done nothing (#2355). This test fails
 * when a script here goes back to comparing by hand. scripts/entrypoint-form.test.mjs
 * holds the repository's other scripts to the same rule.
 *
 * @vitest-environment node
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const HERE = fileURLToPath(new URL('.', import.meta.url));

const withoutComments = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

const files = readdirSync(HERE, { recursive: true })
  .map((name) => String(name).replaceAll('\\', '/'))
  .filter((name) => /\.(mjs|js|cjs)$/.test(name) && !/\.test\.[a-z]+$/.test(name))
  .map((name) => ({ name, code: withoutComments(readFileSync(join(HERE, name), 'utf8')) }));

describe('how a build script tells it was started directly', () => {
  it('finds the scripts', () => {
    expect(files.map((file) => file.name)).toContain('prerender.mjs');
  });

  it('no script reads process.argv[1], the path a hand-built compare starts from', () => {
    expect(files.filter((file) => /process\.argv\[1\]/.test(file.code)).map((file) => file.name)).toEqual([]);
  });

  it('the scripts that guard their own work use import.meta.main', () => {
    const guarded = files.filter((file) => /import\.meta\.main/.test(file.code)).map((file) => file.name);
    for (const name of ['prerender.mjs', 'stage-swa-config.mjs', 'check-bundle.mjs']) expect(guarded, name).toContain(name);
  });

  it('asks for a Node.js that has import.meta.main (24.2 or newer)', () => {
    expect(JSON.parse(readFileSync(join(HERE, '..', 'package.json'), 'utf8')).engines.node).toMatch(/^>=26\./);
  });
});
