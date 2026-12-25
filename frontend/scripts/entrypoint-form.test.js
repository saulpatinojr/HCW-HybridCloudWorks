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
 * The flag has one gap of its own: a Node.js older than 24.2.0 (22.18.0 in the
 * 22 line) does not have it, so there the guard is never true and the script
 * again ends with exit 0 having done nothing. Every script that uses the flag
 * therefore also imports require-new-node.mjs, which stops such a Node.js with
 * a message and exit 1. This test fails when a script uses the flag without it.
 *
 * @vitest-environment node
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { NEEDED, tooOldMessage } from './require-new-node.mjs';

const HERE = fileURLToPath(new URL('.', import.meta.url));

/** The website's copy of the check. A script imports it; importing it is the check. */
const CHECK = 'require-new-node.mjs';

const withoutComments = (text) => text.replace(/^\s*(\/\/|\/\*|\*).*$/gm, '');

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

  it('each of them stops on a Node.js too old to have the flag, by importing the check', () => {
    // Without this, on an old Node.js the flag is undefined: the guard is never true and the script ends with exit 0.
    const unchecked = files.filter(
      (file) => /import\.meta\.main/.test(file.code) && file.name !== CHECK && !/^import '\.\/require-new-node\.mjs';$/m.test(file.code)
    );
    expect(unchecked.map((file) => file.name)).toEqual([]);
  });

  it('the bare flag without the check is caught (the rule above, tried on a made-up script)', () => {
    expect(/^import '\.\/require-new-node\.mjs';$/m.test("import { x } from './x.mjs';\nif (import.meta.main) main();\n")).toBe(false);
  });

  it('the version the check names is the one the package asks for', () => {
    const engines = JSON.parse(readFileSync(join(HERE, '..', 'package.json'), 'utf8')).engines.node;
    expect(engines).toMatch(/^>=26\./);
    expect(engines.startsWith(`>=${NEEDED}.`)).toBe(true);
  });
});

describe('the check itself (require-new-node.mjs)', () => {
  it('says nothing on a Node.js that has the flag, in a file that was started and in one that was imported', () => {
    expect(tooOldMessage({ main: true }, 'v26.15.1')).toBe('');
    expect(tooOldMessage({ main: false }, 'v26.15.1')).toBe('');
  });

  it('on a Node.js without the flag, says it is too old, which version is needed and which was found', () => {
    const message = tooOldMessage({}, 'v20.20.2');
    expect(message).toContain('too old');
    expect(message).toContain(`Node.js ${NEEDED} or newer`);
    expect(message).toContain('v20.20.2');
  });

  it('was imported by this test without stopping it', () => {
    expect(typeof import.meta.main).toBe('boolean');
  });
});
