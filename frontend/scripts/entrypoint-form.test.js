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
 * therefore also imports scripts/lib/require-new-node.mjs, which stops such a Node.js with
 * a message and exit 1. This test fails when a script uses the flag without it.
 *
 * The rule itself is scripts/lib/entrypoint-form.mjs, the one the repository's
 * other scripts are held to, so there is one copy of it. It also runs on its
 * own on every pull request (scripts/check-entrypoint-form.mjs).
 *
 * @vitest-environment node
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { checkProblem, importLineFor, isScript, usesFlag, withoutComments } from '../../scripts/lib/entrypoint-form.mjs';
import { NEEDED, tooOldMessage } from '../../scripts/lib/require-new-node.mjs';

const HERE = fileURLToPath(new URL('.', import.meta.url));

/** A build script's path from the repository root, which is how the rule names a file. */
const fromRoot = (name) => `frontend/scripts/${name}`;

const files = readdirSync(HERE, { recursive: true })
  .map((name) => String(name).replaceAll('\\', '/'))
  .filter(isScript)
  .map((name) => ({ name, code: withoutComments(readFileSync(join(HERE, name), 'utf8')) }));

describe('how a build script tells it was started directly', () => {
  it('finds the scripts', () => {
    expect(files.map((file) => file.name)).toContain('prerender.mjs');
  });

  it('no script reads process.argv[1], the path a hand-built compare starts from', () => {
    expect(files.filter((file) => /process\.argv\[1\]/.test(file.code)).map((file) => file.name)).toEqual([]);
  });

  it('the scripts that guard their own work use import.meta.main', () => {
    const guarded = files.filter((file) => usesFlag(file.code)).map((file) => file.name);
    for (const name of ['prerender.mjs', 'stage-swa-config.mjs', 'check-bundle.mjs']) expect(guarded, name).toContain(name);
  });

  it('each of them stops on a Node.js too old to have the flag, by importing the check', () => {
    // Without this, on an old Node.js the flag is undefined: the guard is never true and the script ends with exit 0.
    const problems = files.map((file) => ({ name: file.name, problem: checkProblem(fromRoot(file.name), file.code) })).filter((entry) => entry.problem);
    expect(problems.map((entry) => `${entry.name}: ${entry.problem}`)).toEqual([]);
  });

  it('the rule catches what it is for, tried on made-up scripts', () => {
    const guard = 'if (import.meta.main) main();\n';
    const problem = (name, text) => checkProblem(fromRoot(name), withoutComments(text));
    expect(importLineFor(fromRoot('a.mjs'))).toBe("import '../../scripts/lib/require-new-node.mjs';");
    expect(problem('a.mjs', `import '../../scripts/lib/require-new-node.mjs';\n${guard}`)).toBe('');
    expect(problem('a.mjs', 'export const a = 1;\n')).toBe('');
    expect(problem('a.mjs', guard)).toMatch(/without importing/);
    expect(problem('a.mjs', 'const invokedDirectly =\n  import.meta.main;\n')).toMatch(/without importing/);
    expect(problem('a.mjs', `// import '../../scripts/lib/require-new-node.mjs';\n${guard}`)).toMatch(/without importing/);
    // A guard on a line that opens with a comment is still a guard.
    expect(problem('a.mjs', '/* v8 ignore next */ if (import.meta.main) main();\n')).toMatch(/without importing/);
    // A wrong path, and the top folder's line in a subfolder, where it leads nowhere; the right one there passes.
    expect(problem('a.mjs', `import './require-new-node.mjs';\n${guard}`)).toMatch(/does not lead/);
    expect(problem('sub/a.mjs', `import '../../scripts/lib/require-new-node.mjs';\n${guard}`)).toMatch(/does not lead/);
    expect(problem('sub/a.mjs', `import '../../../scripts/lib/require-new-node.mjs';\n${guard}`)).toBe('');
  });

  it('the version the check names is the one the package asks for', () => {
    const engines = JSON.parse(readFileSync(join(HERE, '..', 'package.json'), 'utf8')).engines.node;
    expect(engines).toMatch(/^>=26\./);
    expect(engines.startsWith(`>=${NEEDED}.`)).toBe(true);
  });
});

describe('the check itself (scripts/lib/require-new-node.mjs), as the website\'s scripts import it', () => {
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
});
