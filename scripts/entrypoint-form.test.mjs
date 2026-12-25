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

/** Scripts that cannot import the check, so they have it written into the file itself. */
const CARRIES_ITS_OWN = [
  // The lab_images role keeps what its helper needs inside the role.
  'lab-host/ansible/roles/lab_images/files/lab-images.mjs',
  // Fetched with only its two neighbours by the add-on repositories (the sparse checkout in addon-guide-check.yml).
  'scripts/addons/check-guide-drift.mjs',
];

/** The written-out form: the test for the flag, and an exit 1 inside its block. */
const WRITTEN_OUT = /^if \(typeof import\.meta\.main !== 'boolean'\) \{\n(?:(?: .*)?\n)*? {2}process\.exit\(1\);\n\}$/m;

/**
 * What is wrong with how a script takes the check, or '' when nothing is.
 * `name` is the script's path from the repository root, `code` its text without comment lines.
 */
function checkProblem(name, code) {
  if (!/import\.meta\.main/.test(code) || name === CHECK) return '';
  if (CARRIES_ITS_OWN.includes(name)) {
    if (/require-new-node\.mjs'/.test(code)) return 'imports the check, which is not there when the file is used on its own';
    return WRITTEN_OUT.test(code) ? '' : 'does not have the check written out';
  }
  const imported = code.match(/^import '(\.{1,2}\/(?:\.\.\/)*(?:lib\/)?require-new-node\.mjs)';$/m);
  if (!imported) return 'uses import.meta.main without importing the check';
  // The path has to lead to the check itself, from the folder the script is in.
  return join(dirname(name), imported[1]).replaceAll('\\', '/') === CHECK ? '' : 'imports the check by a path that does not lead to it';
}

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

  it('each of them stops on a Node.js too old to have the flag, by importing the check or having it written out', () => {
    // Without this, on an old Node.js the flag is undefined: the guard is never true and the script ends with exit 0.
    const problems = files.map((file) => ({ name: file.name, problem: checkProblem(file.name, file.code) })).filter((entry) => entry.problem);
    expect(problems).toEqual([]);
    const guarded = files.filter((file) => /import\.meta\.main/.test(file.code)).map((file) => file.name);
    for (const name of CARRIES_ITS_OWN) expect(guarded, name).toContain(name);
  });

  it('the rule catches what it is for, tried on made-up scripts', () => {
    const guard = 'if (import.meta.main) main();\n';
    const written = "if (typeof import.meta.main !== 'boolean') {\n  say();\n  process.exit(1);\n}\n";
    // Right: the import from each depth, the written-out form, and a script that does not use the flag.
    expect(checkProblem('scripts/a.mjs', `import './lib/require-new-node.mjs';\n${guard}`)).toBe('');
    expect(checkProblem('scripts/lab/a.mjs', `import '../lib/require-new-node.mjs';\n${guard}`)).toBe('');
    expect(checkProblem(CARRIES_ITS_OWN[0], `${written}${guard}`)).toBe('');
    expect(checkProblem('scripts/a.mjs', 'export const a = 1;\n')).toBe('');
    // Wrong: the bare flag, a path that leads elsewhere, the import only named in a comment line (comment lines are
    // taken out before the rule runs), and a script that carries its own check without the block or without the exit.
    expect(checkProblem('scripts/a.mjs', guard)).toMatch(/without importing/);
    expect(checkProblem('scripts/a.mjs', 'const invokedDirectly =\n  import.meta.main;\n')).toMatch(/without importing/);
    expect(checkProblem('scripts/a.mjs', `import '../lib/require-new-node.mjs';\n${guard}`)).toMatch(/does not lead/);
    expect(checkProblem('scripts/lab/a.mjs', `import './lib/require-new-node.mjs';\n${guard}`)).toMatch(/does not lead/);
    expect(checkProblem('lab-host/a.mjs', `import './require-new-node.mjs';\n${guard}`)).toMatch(/does not lead/);
    expect(checkProblem('scripts/a.mjs', withoutComments(`// import './lib/require-new-node.mjs';\n${guard}`))).toMatch(/without importing/);
    expect(checkProblem(CARRIES_ITS_OWN[0], guard)).toMatch(/written out/);
    expect(checkProblem(CARRIES_ITS_OWN[0], `if (typeof import.meta.main !== 'boolean') {\n}\n${guard}`)).toMatch(/written out/);
    expect(checkProblem(CARRIES_ITS_OWN[1], `import '../lib/require-new-node.mjs';\n${guard}`)).toMatch(/not there/);
  });

  it('the version the check names is the one the package asks for', () => {
    const engines = JSON.parse(readFileSync(join(SCRIPTS, 'package.json'), 'utf8')).engines.node;
    expect(engines).toMatch(/^>=26\./);
    expect(engines.startsWith(`>=${NEEDED}.`)).toBe(true);
    // The written-out copies spell the same version out.
    for (const file of files.filter((entry) => CARRIES_ITS_OWN.includes(entry.name))) {
      expect(file.code, file.name).toContain(`it needs Node.js ${NEEDED} or newer`);
    }
  });
});
