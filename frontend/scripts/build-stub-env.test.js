/**
 * The contrast scan's build must use the placeholder settings, never a
 * developer's own (#1953).
 *
 * `npm run a11y:build` (build-stub-env.mjs) runs the ordinary build with the
 * four placeholder values put in the environment. A developer may also have a
 * `frontend/.env` file that names a real API. vite.config.js merges the
 * environment and then what `loadEnv` reads, which looks as if the file
 * would win. It does not: `loadEnv` itself lets a value from the environment
 * replace the same name from a file. These tests hold that, because the
 * scan's public pages are opened with nothing standing in for the API, and a
 * real address in the bundle would be called.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { loadEnv } from 'vite';
import { STUB_BUILD_ENV } from '../e2e/fixtures/stub-build-env.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const STUB_KEYS = Object.keys(STUB_BUILD_ENV);
const saved = Object.fromEntries(STUB_KEYS.map((key) => [key, process.env[key]]));
const folders = [];

/** A folder holding a `.env` file that gives every placeholder setting a different, real-looking value. */
function folderWithADevelopersEnvFile() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stub-env-'));
  folders.push(dir);
  const lines = STUB_KEYS.map((key) => `${key}=a-developers-own-value-for-${key}`);
  fs.writeFileSync(path.join(dir, '.env'), `${lines.join('\n')}\nONLY_IN_THE_FILE=kept\n`);
  return dir;
}

afterEach(() => {
  for (const key of STUB_KEYS) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
  for (const dir of folders.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe('the placeholder build settings win over a settings file', () => {
  it('reads each placeholder from the environment, whatever a .env file in the folder says', () => {
    const dir = folderWithADevelopersEnvFile();
    Object.assign(process.env, STUB_BUILD_ENV);
    // The merge vite.config.js does: the environment, then what loadEnv reads.
    const merged = { ...process.env, ...loadEnv('production', dir, '') };
    for (const key of STUB_KEYS) expect(merged[key], key).toBe(STUB_BUILD_ENV[key]);
    // The file is still read: a name only it has comes through.
    expect(merged.ONLY_IN_THE_FILE).toBe('kept');
  });

  it('shows the file would be used if the environment did not name the setting', () => {
    // The other half of the proof: without this, the test above could pass
    // because the file was never read at all.
    const dir = folderWithADevelopersEnvFile();
    for (const key of STUB_KEYS) delete process.env[key];
    const merged = { ...process.env, ...loadEnv('production', dir, '') };
    for (const key of STUB_KEYS) expect(merged[key], key).toBe(`a-developers-own-value-for-${key}`);
  });

  it('gives a placeholder for every setting that names the API or the sign-in directory', () => {
    // vite.config.js lists the settings it writes into the bundle
    // (`browserEnvVars`). The ones that say which API the pages call and
    // which directory signs people in all start VITE_AZURE_ or VITE_ENTRA_;
    // one of those with no placeholder would be left to whatever a file says.
    // The rest of the list is not something a page calls our servers with:
    // the three social links, the language settings and the public key of
    // the contact form's challenge.
    const config = fs.readFileSync(path.resolve(here, '../vite.config.js'), 'utf8');
    const list = config.match(/const browserEnvVars = \[([\s\S]*?)\];/);
    expect(list, 'the browserEnvVars list in vite.config.js').not.toBeNull();
    const names = [...list[1].matchAll(/'([A-Z0-9_]+)'/g)].map((found) => found[1]);
    const mustBeStubbed = names.filter((name) => /^VITE_(AZURE|ENTRA)_/.test(name));
    expect(mustBeStubbed.length).toBeGreaterThanOrEqual(4);
    expect([...mustBeStubbed].sort()).toEqual([...STUB_KEYS].sort());
  });

  it('passes the placeholders to the build after the ordinary environment, so they are the ones that count', () => {
    const script = fs.readFileSync(path.resolve(here, 'build-stub-env.mjs'), 'utf8');
    expect(script).toContain('env: { ...process.env, ...STUB_BUILD_ENV }');
  });
});
