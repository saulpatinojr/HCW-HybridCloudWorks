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
 *
 * The rule is in lib/entrypoint-form.mjs, and it is held over every script git
 * tracks, in any folder, not only scripts/ and lab-host/: a script added to
 * another package would otherwise go unchecked. Git is asked for the list
 * (as other tests here do) because a listing of the working folder would also
 * walk every installed package and build output. The same rule runs on its
 * own on every pull request (check-entrypoint-form.mjs, a step in ci.yml),
 * because these tests run only when the scripts path filter matches, and a
 * script in another package may not match it.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { listScripts, readUnder } from './check-entrypoint-form.mjs';
import {
  CARRIES_ITS_OWN,
  CHECK,
  IMPORTS_THE_CHECK,
  NAMES_IT_ONLY,
  checkProblem,
  findProblems,
  hasWrittenOutCheck,
  importLineFor,
  importsTheCheck,
  isScript,
  reachesFlag,
  usesFlag,
  withoutComments,
} from './lib/entrypoint-form.mjs';
import { NEEDED } from './lib/require-new-node.mjs';

const SCRIPTS = fileURLToPath(new URL('.', import.meta.url));
const REPO = join(SCRIPTS, '..');

// Every script git tracks, in any folder, with its comments taken out.
const read = readUnder(REPO);
const files = listScripts(REPO)
  .map((name) => ({ name, text: read(name) }))
  .filter((file) => file.text !== null)
  .map((file) => ({ name: file.name, code: withoutComments(file.text) }));

/** The scripts that are run by hand or by a workflow from this repository, which the older rule about process.argv covers. */
const operations = files.filter((file) => /^(scripts|lab-host)\//.test(file.name));

const LAB_IMAGES = 'lab-host/ansible/roles/lab_images/files/lab-images.mjs';
const GUIDE_DRIFT = 'scripts/addons/check-guide-drift.mjs';

describe('how a script tells it was started directly', () => {
  it('finds the scripts, in every folder', () => {
    expect(operations.length).toBeGreaterThan(100);
    const names = files.map((file) => file.name);
    for (const name of ['scripts/tfc-workspace-busy.mjs', LAB_IMAGES]) expect(names, name).toContain(name);
    // Other packages are read too. They are asked for by folder and not by file name: a pull request that only
    // renames a file there does not run this test, and would otherwise break it on main.
    for (const folder of ['frontend/scripts/', 'frontend/src/', 'functions/', 'vps-agent/']) {
      expect(names.some((name) => name.startsWith(folder)), folder).toBe(true);
    }
    // Tests and installed packages are left out.
    expect(names.filter((name) => /\.test\.[a-z]+$/.test(name) || name.includes('node_modules/'))).toEqual([]);
  });

  it('no script reads process.argv[1], the path a hand-built compare starts from', () => {
    expect(operations.filter((file) => /process\.argv\[1\]/.test(file.code)).map((file) => file.name)).toEqual([]);
  });

  it('the scripts that guard their own work use import.meta.main', () => {
    const guarded = files.filter((file) => usesFlag(file.code)).map((file) => file.name);
    expect(guarded.length).toBeGreaterThan(40);
    for (const name of ['scripts/tfc-workspace-busy.mjs', 'scripts/ci-green-for-commit.mjs', 'scripts/check-functions-deploy-in-progress.mjs', LAB_IMAGES]) {
      expect(guarded, name).toContain(name);
    }
  });

  it('each of them, in any folder, stops on a Node.js too old to have the flag, by importing the check or having it written out', () => {
    // Without this, on an old Node.js the flag is undefined: the guard is never true and the script ends with exit 0.
    const problems = files.map((file) => ({ name: file.name, problem: checkProblem(file.name, file.code) })).filter((entry) => entry.problem);
    expect(problems.map((entry) => `${entry.name}: ${entry.problem}`)).toEqual([]);
    const guarded = files.filter((file) => usesFlag(file.code)).map((file) => file.name);
    for (const name of [...CARRIES_ITS_OWN, LAB_IMAGES]) expect(guarded, name).toContain(name);
  });

  it('the version the check names is the one the package asks for', () => {
    const engines = JSON.parse(readFileSync(join(SCRIPTS, 'package.json'), 'utf8')).engines.node;
    expect(engines).toMatch(/^>=26\./);
    expect(engines.startsWith(`>=${NEEDED}.`)).toBe(true);
    // The written-out copies spell the same version out: the two there are today, and any added later in any folder.
    // (Not an exact list: a pull request that adds one to another package does not run this test.)
    const written = files.filter((file) => hasWrittenOutCheck(file.code));
    for (const name of [LAB_IMAGES, GUIDE_DRIFT]) expect(written.map((file) => file.name), name).toContain(name);
    for (const file of written) expect(file.code, file.name).toContain(`it needs Node.js ${NEEDED} or newer`);
  });
});

describe('the rule, tried on made-up files', () => {
  const guard = 'if (import.meta.main) main();\n';
  const written = "if (typeof import.meta.main !== 'boolean') {\n  say();\n  process.exit(1);\n}\n";
  const problem = (name, text) => checkProblem(name, withoutComments(text));

  it('passes a script that imports the check from any depth, and one that does not use the flag', () => {
    expect(problem('scripts/a.mjs', `import './lib/require-new-node.mjs';\n${guard}`)).toBe('');
    expect(problem('scripts/lab/a.mjs', `import '../lib/require-new-node.mjs';\n${guard}`)).toBe('');
    expect(problem('frontend/scripts/a.mjs', `import '../../scripts/lib/require-new-node.mjs';\n${guard}`)).toBe('');
    expect(problem('frontend/scripts/sub/a.mjs', `import "../../../scripts/lib/require-new-node.mjs";\n${guard}`)).toBe('');
    expect(problem('scripts/a.mjs', 'export const a = 1;\n')).toBe('');
    expect(problem('functions/src/a.js', "const here = import.meta.url;\nconst dir = import.meta.dirname;\nconst mode = import.meta.env?.MODE;\n")).toBe('');
    expect(problem(CHECK, 'const message = tooOldMessage(import.meta, process.version);\n')).toBe('');
  });

  it('refuses the bare flag, and a path that leads somewhere else, and says which line to add', () => {
    expect(problem('scripts/a.mjs', guard)).toMatch(/without importing the check: add the line import '\.\/lib\/require-new-node\.mjs';/);
    expect(problem('scripts/a.mjs', 'const invokedDirectly =\n  import.meta.main;\n')).toMatch(/without importing/);
    expect(problem('scripts/a.mjs', `import '../lib/require-new-node.mjs';\n${guard}`)).toMatch(/does not lead/);
    expect(problem('scripts/lab/a.mjs', `import './lib/require-new-node.mjs';\n${guard}`)).toMatch(/does not lead to it: the line is import '\.\.\/lib\/require-new-node\.mjs';/);
    expect(problem('frontend/scripts/a.mjs', `import './require-new-node.mjs';\n${guard}`)).toMatch(/does not lead/);
    expect(problem('frontend/scripts/sub/a.mjs', `import '../../scripts/lib/require-new-node.mjs';\n${guard}`)).toMatch(/does not lead/);
    // A file of the same name somewhere else is not the check, and neither is a package of that name.
    expect(problem('scripts/a.mjs', `import './require-new-node.mjs';\n${guard}`)).toMatch(/does not lead/);
    expect(problem('scripts/a.mjs', `import 'require-new-node.mjs';\n${guard}`)).toMatch(/without importing/);
    // An import that takes something from the check is not the plain line the rule asks for.
    expect(problem('scripts/a.mjs', `import { NEEDED } from './lib/require-new-node.mjs';\n${guard}`)).toMatch(/without importing/);
  });

  it('a file in any other folder writes the check out, and is told so, with the way to import it instead', () => {
    for (const name of ['functions/src/tools/a.mjs', 'vps-agent/bin/a.js', 'agentic-worker/a.js', 'docs/tools/a.mjs', 'new-package/a.ts', 'a.mjs', 'lab-host/a.mjs']) {
      expect(importsTheCheck(name), name).toBe(false);
      expect(problem(name, `${written}${guard}`), name).toBe('');
      const found = problem(name, guard);
      expect(found, name).toMatch(/does not have the check written out/);
      expect(found, name).toContain('may be copied or deployed without scripts/');
      expect(found, name).toContain('copy the block that starts "if (typeof import.meta.main !== \'boolean\') {" from scripts/addons/check-guide-drift.mjs');
      expect(found, name).toContain('add its folder to IMPORTS_THE_CHECK in scripts/lib/entrypoint-form.mjs');
      expect(found, name).toContain(importLineFor(name));
    }
    expect(importLineFor('functions/src/tools/a.mjs')).toBe("import '../../../scripts/lib/require-new-node.mjs';");
    // Importing the check from there is refused: the check is not shipped with the file.
    expect(problem('functions/src/tools/a.mjs', `import '../../../scripts/lib/require-new-node.mjs';\n${guard}`)).toMatch(/not there/);
    expect(problem(LAB_IMAGES, `import '../../../../../scripts/lib/require-new-node.mjs';\n${guard}`)).toMatch(/not there/);
    // Also with the block written out, and however the import is spelled: any import of the check fails where it is not shipped.
    expect(problem('vps-agent/a.mjs', `import '../scripts/lib/require-new-node.mjs';\n${written}${guard}`)).toMatch(/not there/);
    expect(problem('vps-agent/a.mjs', `import { NEEDED } from '../scripts/lib/require-new-node.mjs';\n${written}${guard}`)).toMatch(/not there/);
    expect(problem('vps-agent/a.mjs', `import '../scripts/lib/require-new-node.mjs'; // the check\n${written}${guard}`)).toMatch(/not there/);
  });

  it('a file that travels without its folder writes the check out too', () => {
    expect(problem(CARRIES_ITS_OWN[0], `${written}${guard}`)).toBe('');
    expect(problem(CARRIES_ITS_OWN[0], guard)).toMatch(/written out/);
    expect(problem(CARRIES_ITS_OWN[0], `if (typeof import.meta.main !== 'boolean') {\n}\n${guard}`)).toMatch(/written out/);
    expect(problem(CARRIES_ITS_OWN[0], `import '../lib/require-new-node.mjs';\n${guard}`)).toMatch(/not there/);
  });

  it('a comment is not code: the import named in one does not count, and a guard after one does', () => {
    const line = "import './lib/require-new-node.mjs';";
    expect(problem('scripts/a.mjs', `// ${line}\n${guard}`)).toMatch(/without importing/);
    expect(problem('scripts/a.mjs', `/**\n * ${line}\n */\n${guard}`)).toMatch(/without importing/);
    // A block comment whose lines do not start with a star.
    expect(problem('scripts/a.mjs', `/*\n${line}\n*/\n${guard}`)).toMatch(/without importing/);
    expect(problem('scripts/a.mjs', `/* not yet:\n${line}\n*/ ${guard}`)).toMatch(/without importing/);
    // A guard on a line that opens with a comment is still a guard.
    expect(problem('scripts/a.mjs', '/* v8 ignore next */ if (import.meta.main) main();\n')).toMatch(/without importing/);
    expect(problem('scripts/a.mjs', '/* one */ /* two */ if (import.meta.main) main();\n')).toMatch(/without importing/);
    expect(problem('functions/a.mjs', '  /* v8 ignore next */ if (import.meta.main) main();\n')).toMatch(/written out/);
    // A file that only names the flag in comments does not use it.
    expect(problem('scripts/a.mjs', '// import.meta.main is not used here\n/** nor here: import.meta.main */\nexport const a = 1;\n')).toBe('');
    // And the import still counts when a comment sits before it on its line.
    expect(problem('scripts/a.mjs', `/* the check */ ${line}\n${guard}`)).toBe('');
  });

  it('sees the flag reached another way: by name in square brackets, split over lines, or through the whole object', () => {
    for (const reach of [
      "if (import.meta['main']) main();\n",
      'if (import.meta?.main) main();\n',
      'if (import\n  .meta\n  .main) main();\n',
      'const meta = import.meta;\nif (meta.main) main();\n',
      'const { main: direct } = import.meta;\nif (direct) main();\n',
      'if (started(import.meta)) main();\n',
    ]) {
      expect(reachesFlag(reach), reach).toBe(true);
      for (const name of ['scripts/a.mjs', 'vps-agent/a.js']) {
        const found = problem(name, reach);
        expect(found, reach).toMatch(/in a way this rule cannot read/);
        expect(found, reach).toContain('write import.meta.main plainly');
      }
      // With the check taken in the form the folder asks for, it passes.
      expect(problem('scripts/a.mjs', `import './lib/require-new-node.mjs';\n${reach}`), reach).toBe('');
      expect(problem('vps-agent/a.js', `${written}${reach}`), reach).toBe('');
    }
  });

  it('a file that reads some other part of import.meta the rule does not know is told how to say so, not to add the check', () => {
    for (const other of ['if (import.meta.vitest) test();\n', 'if (import.meta.SSR) render();\n', "const name = 'import.meta';\n"]) {
      const found = problem('frontend/src/a.js', other);
      expect(found, other).toMatch(/in a way this rule cannot read/);
      expect(found, other).toContain('add that part to REACHES in scripts/lib/entrypoint-form.mjs');
      expect(found, other).toContain('add the file to NAMES_IT_ONLY');
      expect(found, other).not.toMatch(/written out/);
    }
  });

  it('taking comments out of an unusual file does not take long', () => {
    const started = Date.now();
    expect(withoutComments(`${'/* a */ '.repeat(20000)}if (import.meta.main) main();\n`)).toBe('if (import.meta.main) main();\n');
    // Lines that open a comment that never closes: nothing to take out.
    const open = '/*\n'.repeat(200000);
    expect(withoutComments(open)).toBe(open);
    expect(Date.now() - started).toBeLessThan(5000);
  });

  it('reads JavaScript and TypeScript, and leaves out tests and installed packages', () => {
    for (const name of ['a.mjs', 'a.cjs', 'a.js', 'a.jsx', 'a.ts', 'a.mts', 'a.cts', 'a.tsx', 'deep/in/a/folder/a.mjs']) expect(isScript(name), name).toBe(true);
    for (const name of ['a.test.mjs', 'a.test.js', 'a.spec.ts', 'node_modules/x/a.js', 'p/node_modules/x/a.js', 'a.json', 'a.md', 'a.mjs.txt']) {
      expect(isScript(name), name).toBe(false);
    }
  });

  it('findProblems reads only scripts, passes over a file that cannot be read, and names each finding', () => {
    const texts = { 'scripts/a.mjs': guard, 'functions/b.js': guard, 'scripts/c.mjs': 'export const c = 1;\n', 'scripts/d.test.mjs': guard, 'README.md': guard };
    const asked = [];
    const found = findProblems([...Object.keys(texts), 'scripts/gone.mjs'], (name) => {
      asked.push(name);
      return texts[name] ?? null;
    });
    expect(asked).toEqual(['scripts/a.mjs', 'functions/b.js', 'scripts/c.mjs', 'scripts/gone.mjs']);
    expect(found.map((entry) => entry.name)).toEqual(['scripts/a.mjs', 'functions/b.js']);
    expect(found[0].problem).toMatch(/without importing/);
    expect(found[1].problem).toMatch(/written out/);
  });
});

describe('the lists the rule keeps', () => {
  const byName = new Map(files.map((file) => [file.name, file.code]));

  it('every folder that imports the check exists, ends with a slash and has its reason', () => {
    for (const [folder, reason] of Object.entries(IMPORTS_THE_CHECK)) {
      expect(folder, folder).toMatch(/\/$/);
      expect(reason.trim(), folder).not.toBe('');
      expect(files.some((file) => file.name.startsWith(folder)), folder).toBe(true);
    }
  });

  it('every file that carries its own check is inside one of those folders, and still uses the flag', () => {
    for (const name of CARRIES_ITS_OWN) {
      expect(Object.keys(IMPORTS_THE_CHECK).some((folder) => name.startsWith(folder)), name).toBe(true);
      expect(usesFlag(byName.get(name) ?? ''), name).toBe(true);
    }
  });

  it('every file listed as only naming the object still does, so the list cannot go stale', () => {
    for (const name of NAMES_IT_ONLY) {
      const code = byName.get(name) ?? '';
      expect(reachesFlag(code) && !usesFlag(code), name).toBe(true);
    }
  });
});

describe('the check as ci.yml runs it (check-entrypoint-form.mjs)', () => {
  it('runs when invoked directly and says what it read', () => {
    const run = spawnSync(process.execPath, ['check-entrypoint-form.mjs'], { cwd: SCRIPTS, encoding: 'utf8' });
    expect(run.status, run.stderr).toBe(0);
    expect(run.stdout).toMatch(/Every script that uses import\.meta\.main stops on a Node\.js too old to have it; \d+ files read\./);
  });

  it('a symbolic link, a folder and a missing file are passed over; a link is never followed', () => {
    expect(readUnder(REPO)('scripts')).toBe(null);
    expect(readUnder(REPO)('scripts/no-such-file.mjs')).toBe(null);
    expect(readUnder(REPO)(CHECK)).toContain('export const NEEDED');
    const folder = mkdtempSync(join(tmpdir(), 'entrypoint-form-'));
    try {
      writeFileSync(join(folder, 'real.mjs'), 'export const a = 1;\n');
      symlinkSync(join(folder, 'real.mjs'), join(folder, 'link.mjs'));
      expect(readUnder(folder)('real.mjs')).toBe('export const a = 1;\n');
      expect(readUnder(folder)('link.mjs')).toBe(null);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  it('ci.yml runs it on every pull request, outside the path filter', () => {
    const ci = readFileSync(join(REPO, '.github', 'workflows', 'ci.yml'), 'utf8');
    const at = ci.indexOf('run: node check-entrypoint-form.mjs');
    expect(at, 'no ci.yml step runs `node check-entrypoint-form.mjs`').toBeGreaterThan(-1);
    const step = ci.slice(ci.lastIndexOf('- name:', at), at);
    expect(step).toMatch(/if: matrix\.name == 'scripts \(operations\)'/);
    expect(step).not.toMatch(/matrix\.relevant/);
  });
});
