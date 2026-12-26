/**
 * Does import.meta.main still mean what the scripts here rely on?
 *
 * About 60 scripts decide "was I started directly?" with import.meta.main,
 * Node's own flag: true in the file node was started with, false in a file
 * that was only imported. Node.js documents the flag as "Stability: 1.0 -
 * Early development" (https://nodejs.org/api/esm.html#importmetamain), which
 * means a later release may change it. Two other tests stand beside this one
 * and neither would notice a change of meaning:
 *
 *  - entrypoint-form.test.mjs reads the scripts' text, to hold them to the flag;
 *  - lib/require-new-node.mjs stops a Node.js that does not have the flag at
 *    all, and says nothing when the flag is there but wrong.
 *
 * So this test asks Node.js itself. It writes a tiny made-up script into a
 * temporary folder, starts it as a separate node program in each way the
 * scripts are started, and reads what the flag was. One of those ways is
 * through a symbolic link (a file or folder name that points at another one).
 * No repository script is run. It also looks at the flag in this test file,
 * because the tests import the scripts and must not set their work going.
 *
 * It runs on the Node.js the tests run on. In CI that is the newest release of
 * the line the workflows name (`node-version: '26'` means "the newest 26"), so
 * it is at least as new as the exact version pinned for the lab host.
 *
 * IF THIS TEST FAILS, do not change it to match. Every script guarded by
 * `if (import.meta.main)` would either run nothing and end with exit 0 (which
 * a workflow reads as "all clear"), or run its work when a test only imported
 * it. Tell the owner; the scripts need another way to answer the question
 * before they can run on that Node.js. Until then:
 *
 *  - in a pull request that raises a Node.js version (a new line in the
 *    workflows, or the lab host's pin): do not merge the raise;
 *  - in a pull request that raises nothing, or on main: CI took a new release
 *    of the same line by itself, and that release changed the flag. Name the
 *    last good release in the workflows' `node-version` lines (for example
 *    '26.15.1' in place of '26') and hold the lab host's pin where it is.
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/** The made-up script: it reports the flag, and its guarded block says when it ran. */
const PROBE = [
  'export const flag = import.meta.main;',
  "console.log('probe flag=' + String(import.meta.main));",
  "if (import.meta.main) console.log('probe guarded block ran');",
  '',
].join('\n');

/** A second file that only imports the first, the way a test imports a script. */
const importer = (statement) =>
  [statement, "console.log('importer flag=' + String(import.meta.main));", "if (import.meta.main) console.log('importer guarded block ran');", ''].join('\n');

let root; // the temporary folder, removed at the end
let folder; // a folder inside it whose name has a space, as a Windows user folder can
let fileLinkWorks = true; // false only on a Windows account that may not make a link to a file

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'main-flag-'));
  folder = join(root, 'with space');
  mkdirSync(join(folder, 'real'), { recursive: true });
  writeFileSync(join(folder, 'real', 'probe.mjs'), PROBE);
  writeFileSync(join(folder, 'real', 'static-importer.mjs'), importer("import './probe.mjs';"));
  writeFileSync(join(folder, 'real', 'dynamic-importer.mjs'), importer("await import('./probe.mjs');"));
  // 'junction' is the kind of folder link Windows lets any account make; elsewhere it is an ordinary link.
  symlinkSync(join(folder, 'real'), join(folder, 'link-to-folder'), 'junction');
  try {
    symlinkSync(join(folder, 'real', 'probe.mjs'), join(folder, 'link-to-file.mjs'), 'file');
  } catch (err) {
    if (process.platform !== 'win32' || err.code !== 'EPERM') throw err;
    fileLinkWorks = false;
  }
});

afterAll(() => {
  if (root) rmSync(root, { recursive: true, force: true });
});

/** Starts node with these arguments in the temporary folder; gives back the lines it printed. */
function start(...args) {
  // NODE_OPTIONS is emptied so that a setting on this computer cannot add output of its own.
  const got = spawnSync(process.execPath, args, { cwd: folder, encoding: 'utf8', timeout: 30_000, env: { ...process.env, NODE_OPTIONS: '' } });
  const ended = `exit ${got.status}${got.signal ? `, stopped by ${got.signal}` : ''}${got.error ? `, ${got.error.message}` : ''}`;
  const said = `node ${process.version} ${args.join(' ')}\n${ended}\n${got.stdout}${got.stderr}`;
  expect(got.status, said).toBe(0);
  return got.stdout.trim().split(/\r?\n/);
}

const STARTED = ['probe flag=true', 'probe guarded block ran'];

describe('import.meta.main, asked of the Node.js these tests run on', () => {
  it.each([
    ['by its full path', () => [join(folder, 'real', 'probe.mjs')]],
    ['by a path from the current folder', () => [join('real', 'probe.mjs')]],
    ['with arguments after its name', () => [join(folder, 'real', 'probe.mjs'), '--check', 'a file.txt']],
  ])('is true in a script that was started directly, %s, and its guarded block runs', (_how, args) => {
    expect(start(...args())).toEqual(STARTED);
  });

  it.each([
    ['an import statement', 'static-importer.mjs'],
    ['import() while running', 'dynamic-importer.mjs'],
  ])('is false in a script that was only imported, by %s, and its guarded block does not run', (_how, file) => {
    // The imported file prints first, then the file that was started. Only the started one is "main".
    expect(start(join(folder, 'real', file))).toEqual(['probe flag=false', 'importer flag=true', 'importer guarded block ran']);
  });

  it('is false in a script imported from a one-line command (node -e)', () => {
    const address = pathToFileURL(join(folder, 'real', 'probe.mjs')).href;
    expect(start('--input-type=module', '-e', `await import(${JSON.stringify(address)});`)).toEqual(['probe flag=false']);
  });

  it('is false in a test file, and in what it imports, under the test runner', async () => {
    // Nearly every test here imports a guarded script. Were the flag true in here, importing would set the script going.
    expect(import.meta.main).toBe(false);
    const address = `${pathToFileURL(join(folder, 'real', 'probe.mjs')).href}?in-test`;
    await expect(import(/* @vite-ignore */ address)).resolves.toMatchObject({ flag: false });
  });

  it('is true in a script started through a symbolic link to its folder (the case that broke the hand-built compares, #2355)', () => {
    expect(start(join(folder, 'link-to-folder', 'probe.mjs'))).toEqual(STARTED);
  });

  it('is true in a script started through a symbolic link to the file', (ctx) => {
    // Left out, and shown as skipped, only on a Windows account that may not make a link to a file. In CI it must run.
    if (process.env.CI) expect(fileLinkWorks).toBe(true);
    if (!fileLinkWorks) ctx.skip();
    expect(start(join(folder, 'link-to-file.mjs'))).toEqual(STARTED);
  });
});
