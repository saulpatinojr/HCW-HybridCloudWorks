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
 *
 * The flag has one gap of its own: a Node.js older than 24.2.0 (22.18.0 in
 * the 22 line) does not have it, so there the guard is never true and the
 * script again ends with exit 0 having done nothing. Every script that uses
 * the flag therefore also takes the check in lib/require-new-node.mjs, which
 * stops such a Node.js with a message and exit 1. This test fails when a
 * script uses the flag without it.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { NEEDED } from './lib/require-new-node.mjs';

const SCRIPTS = fileURLToPath(new URL('.', import.meta.url));
const LAB_HOST = fileURLToPath(new URL('../lab-host', import.meta.url));

/** Script files under a folder, tests and installed packages left out. */
const scriptsUnder = (folder) =>
  readdirSync(folder, { recursive: true })
    .map((name) => String(name).replaceAll('\\', '/'))
    .filter((name) => /\.(mjs|js|cjs)$/.test(name) && !/\.test\.[a-z]+$/.test(name) && !name.split('/').includes('node_modules'));

/** A file's code with its comment lines taken out (a whole line that starts with //, /* or *), so a comment that names the old form is not a finding. */
const withoutComments = (text) => text.replace(/^\s*(\/\/|\/\*|\*).*$/gm, '');

// The website's own build scripts are held to the same rule by frontend/scripts/entrypoint-form.test.js,
// which runs with the website's tests.
const files = [
  ...scriptsUnder(SCRIPTS).map((name) => ({ name: `scripts/${name}`, code: withoutComments(readFileSync(join(SCRIPTS, name), 'utf8')) })),
  ...scriptsUnder(LAB_HOST).map((name) => ({ name: `lab-host/${name}`, code: withoutComments(readFileSync(join(LAB_HOST, name), 'utf8')) })),
];

/** The shared check. A script imports it; importing it is the check. */
const CHECK = 'scripts/lib/require-new-node.mjs';

/** Scripts that are copied or fetched without their folder, so they cannot import the check and carry it inline. */
const TRAVELS_ALONE = [
  // Copied to the lab host on its own by the lab_images role.
  'lab-host/ansible/roles/lab_images/files/lab-images.mjs',
  // Fetched with two siblings by the add-on repositories (the sparse checkout in addon-guide-check.yml).
  'scripts/addons/check-guide-drift.mjs',
];

/** The first line of the inline form. */
const INLINE_CHECK = "if (typeof import.meta.main !== 'boolean') {";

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

  it('each of them stops on a Node.js too old to have the flag, by importing the check or carrying it inline', () => {
    // Without this, on an old Node.js the flag is undefined: the guard is never true and the script ends with exit 0.
    const guarded = files.filter((file) => /import\.meta\.main/.test(file.code) && file.name !== CHECK);
    const unchecked = guarded.filter((file) => {
      if (TRAVELS_ALONE.includes(file.name)) return !file.code.includes(INLINE_CHECK);
      const imported = file.code.match(/^import '(\.{1,2}\/(?:lib\/)?require-new-node\.mjs)';$/m);
      // The path has to lead to the check itself, from the folder the script is in.
      return !imported || join(dirname(file.name), imported[1]).replaceAll('\\', '/') !== CHECK;
    });
    expect(unchecked.map((file) => file.name)).toEqual([]);
    for (const name of TRAVELS_ALONE) expect(guarded.map((file) => file.name), name).toContain(name);
  });

  it('a script that travels alone does not import the check, which would not be there', () => {
    const importing = files.filter((file) => TRAVELS_ALONE.includes(file.name) && /require-new-node\.mjs'/.test(file.code));
    expect(importing.map((file) => file.name)).toEqual([]);
  });

  it('the bare flag without the check is caught (the rule above, tried on made-up scripts)', () => {
    const bare = "import { x } from './lib/x.mjs';\nif (import.meta.main) main();\n";
    expect(/^import '(\.{1,2}\/(?:lib\/)?require-new-node\.mjs)';$/m.test(bare)).toBe(false);
    expect(bare.includes(INLINE_CHECK)).toBe(false);
  });

  it('the version the check names is the one the package asks for', () => {
    const engines = JSON.parse(readFileSync(join(SCRIPTS, 'package.json'), 'utf8')).engines.node;
    expect(engines).toMatch(/^>=26\./);
    expect(engines.startsWith(`>=${NEEDED}.`)).toBe(true);
    // The inline copies spell the same version out.
    for (const file of files.filter((entry) => TRAVELS_ALONE.includes(entry.name))) {
      expect(file.code, file.name).toContain(`it needs Node.js ${NEEDED} or newer`);
    }
  });
});
