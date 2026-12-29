/**
 * The site only READS from Bee, and this test is what holds it to that (ADR
 * 0058). A Bee token has no narrower form: the same token can change and
 * delete everything in the owner's Bee account, so nothing at Bee stops this
 * site from doing it. The rule lives here, by reading the source, the way
 * community-days/only-read-calls.test.js does for that key.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect, vi } from 'vitest';
import * as api from './api.js';
import { createBeeClient } from './client.js';

const SRC = fileURLToPath(new URL('../..', import.meta.url));
const HOST = 'api.developer.bee.amazon.dev';
const code = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const sources = readdirSync(SRC, { recursive: true })
  .map((name) => String(name).replace(/\\/g, '/'))
  .filter((name) => name.endsWith('.js') && !name.endsWith('.test.js'))
  .map((name) => ({ name, text: code(readFileSync(join(SRC, name), 'utf8')) }));
const sourceOf = (name) => sources.find((one) => one.name === name).text;

const answering = (body = {}) =>
  vi.fn(async () => ({ ok: true, status: 200, headers: { get: () => null }, text: async () => JSON.stringify(body) }));
const clientOver = (fetchImpl) =>
  createBeeClient({
    token: 'not-a-real-token',
    fetchImpl,
    resolve: async () => ({ address: '93.184.216.34' }),
    dispatcherFor: () => null,
  });

describe('the site only reads from Bee', () => {
  it('names the API’s host in one constants file, which imports nothing and sends nothing', () => {
    expect(sources.length).toBeGreaterThan(300);
    expect(sources.filter(({ text }) => text.includes(HOST)).map(({ name }) => name)).toEqual(['lib/bee/api.js']);
    expect(sourceOf('lib/bee/api.js')).not.toMatch(/\bimport\b|\bfetch\b|\brequire\(/);
  });

  it('lets only the client and the Test button take the address, by name', () => {
    // Any quoted path that ends in this folder's api.js, whatever the quotes or the way round to it.
    const naming = (name) => (name.startsWith('lib/bee/') ? /['"`][^'"`\n]*\bapi(\.js)?['"`]/ : /['"`][^'"`\n]*\bbee\/api(\.js)?['"`]/);
    const takers = sources.filter(({ name, text }) => name !== 'lib/bee/api.js' && naming(name).test(text));
    for (const quiet of [`from "./api.js"`, 'await import("./api.js")', `'./../bee/api.js'`, 'import(`./api.js`)']) expect(naming('lib/bee/x.js').test(quiet)).toBe(true);
    expect(takers.map(({ name }) => name).sort()).toEqual(['lib/bee/client.js', 'lib/integrations/connection-probe.js']);
    for (const { text } of takers) expect(text).not.toMatch(/import \* as \w+ from '[^']*api\.js'|export [^;]*from '[^']*bee\/api\.js'/);
    // The client hands the address to no one.
    expect(sourceOf('lib/bee/client.js')).not.toMatch(/export \{|export \*/);
  });

  it('writes no HTTP method but GET, no body and no path of its own in the client', () => {
    const client = sourceOf('lib/bee/client.js');
    const methods = [...client.matchAll(/method\s*:\s*([^,\n}]+)/g)].map((match) => match[1].trim());
    expect(methods).toEqual(["'GET'"]);
    expect(client).not.toMatch(/\b(POST|PUT|PATCH|DELETE)\b|\bbody\s*:/);
    expect(client).not.toMatch(/['"`]\/v1/);
    expect(client.match(/guardedFetch\(/g)).toHaveLength(1);
  });

  it('knows three lists and two kinds of item, and the photos, places, facts and briefs are not among them', () => {
    expect(api.ALLOWED_PATHS).toEqual(['/v1/changes', '/v1/journals', '/v1/conversations']);
    expect(api.ALLOWED_ITEM_PATHS).toEqual(['/v1/journals', '/v1/conversations']);
    const paths = [...sourceOf('lib/bee/api.js').matchAll(/\/v1\/[a-z-]+/g)].map(([path]) => path);
    expect([...new Set(paths)].sort()).toEqual(['/v1/changes', '/v1/conversations', '/v1/journals', '/v1/me']);
  });

  it('sends a GET with the token in the header only, and follows no redirect', async () => {
    const fetchImpl = answering({ journals: [], conversations: [], next_cursor: null });
    const client = clientOver(fetchImpl);
    await client.changes('place');
    await client.voiceNotes();
    await client.conversations();
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    for (const [url, options] of fetchImpl.mock.calls) {
      expect(new URL(url).host).toBe(HOST);
      expect(url).not.toContain('not-a-real-token');
      expect(options.method).toBe('GET');
      expect(options.body).toBeUndefined();
      expect(options.redirect).toBe('manual');
      expect(options.headers.Authorization).toBe('Bearer not-a-real-token');
    }
  });

  it('refuses an id that could change the path, before anything is sent', async () => {
    const fetchImpl = answering();
    const client = clientOver(fetchImpl);
    for (const id of ['../facts', 'a/b', '', 'x?y=1', 'a b', '%2e%2e']) {
      await expect(client.voiceNote(id)).rejects.toMatchObject({ code: 'BEE_PATH_REFUSED' });
      await expect(client.conversation(id)).rejects.toMatchObject({ code: 'BEE_PATH_REFUSED' });
    }
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
