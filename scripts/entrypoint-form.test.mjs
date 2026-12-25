/**
 * Every script decides "was I started directly?" the same way: import.meta.main.
 *
 * A script that also exports functions for its tests runs its own work only
 * when node was started with that file. Scripts used to work that out by
 * comparing their address with process.argv[1], and each hand-built compare
 * failed somewhere: a Windows path, a path with a space, a symbolic link
 * (#2355). Each time the script took itself for an imported module, ran
 * nothing and ended with exit 0, which a workflow reads as "all clear".
 * import.meta.main is Node's own answer and has none of those cases. This
 * test fails when a script goes back to comparing by hand.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SCRIPTS = fileURLToPath(new URL('.', import.meta.url));
const LAB_HOST = fileURLToPath(new URL('../lab-host', import.meta.url));

/** Script files under a folder, tests and installed packages left out. */
const scriptsUnder = (folder) =>
  readdirSync(folder, { recursive: true })
    .map((name) => String(name).replaceAll('\\', '/'))
    .filter((name) => /\.(mjs|js|cjs)$/.test(name) && !/\.test\.[a-z]+$/.test(name) && !name.split('/').includes('node_modules'));

/** A file's code with comments taken out, so a comment that names the old form is not a finding. */
const withoutComments = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

// The website's own build scripts are held to the same rule by frontend/scripts/entrypoint-form.test.js,
// which runs with the website's tests.
const files = [
  ...scriptsUnder(SCRIPTS).map((name) => ({ name: `scripts/${name}`, code: withoutComments(readFileSync(join(SCRIPTS, name), 'utf8')) })),
  ...scriptsUnder(LAB_HOST).map((name) => ({ name: `lab-host/${name}`, code: withoutComments(readFileSync(join(LAB_HOST, name), 'utf8')) })),
];

describe('how a script tells it was started directly', () => {
  it('finds the scripts', () => {
    expect(files.length).toBeGreaterThan(100);
    expect(files.map((file) => file.name)).toContain('scripts/tfc-workspace-busy.mjs');
    expect(files.map((file) => file.name)).toContain('lab-host/ansible/roles/lab_images/files/lab-images.mjs');
  });

  it('no script reads process.argv[1], the path a hand-built compare starts from', () => {
    expect(files.filter((file) => /process\.argv\[1\]/.test(file.code)).map((file) => file.name)).toEqual([]);
  });

  it('the scripts that guard their own work use import.meta.main', () => {
    const guarded = files.filter((file) => /import\.meta\.main/.test(file.code)).map((file) => file.name);
    expect(guarded.length).toBeGreaterThan(40);
    for (const name of ['scripts/tfc-workspace-busy.mjs', 'scripts/ci-green-for-commit.mjs', 'scripts/check-functions-deploy-in-progress.mjs', 'lab-host/ansible/roles/lab_images/files/lab-images.mjs']) {
      expect(guarded, name).toContain(name);
    }
  });

  it('runs on a Node.js that has import.meta.main (24.2 or newer; every package here asks for 26.13)', () => {
    // On an older Node.js the flag is undefined, and every guarded script would do nothing and exit 0.
    expect(typeof import.meta.main === 'boolean' || import.meta.main === undefined).toBe(true);
    const [major, minor] = process.versions.node.split('.').map(Number);
    expect(major > 24 || (major === 24 && minor >= 2)).toBe(true);
    expect(JSON.parse(readFileSync(join(SCRIPTS, 'package.json'), 'utf8')).engines.node).toMatch(/^>=26\./);
  });
});
