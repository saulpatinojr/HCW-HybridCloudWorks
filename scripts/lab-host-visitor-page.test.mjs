/**
 * The visitor's page on the lab host (ADR 0065; lab-host/coder/visitor/): who it
 * takes the key from, where the key goes, and what the visitor sees. Its Caddy
 * rules are asked of a real Caddy in lab-host/ansible/roles/coder/tests/
 * visitor_route_check.py. In CI this runs in the `scripts (operations)` row.
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import * as launcher from '../lab-host/coder/launcher/launcher-config.js';
import { KEY_MESSAGE, KEY_PATH, MESSAGES, readSiteMessage, runVisitorPage, SITE_ORIGINS, STATES, WAIT } from '../lab-host/coder/visitor/visitor.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (relative) => readFileSync(path.join(repoRoot, relative), 'utf8');
const PAGE_DIR = 'lab-host/coder/visitor';
const KEY = `${'a'.repeat(10)}-${'b'.repeat(22)}`;
const given = { key: KEY, seconds: 3000 };
const listIn = (text, name) => [...new RegExp(`^${name}:\\n((?: {2}- .+\\n)+)`, 'm').exec(text)[1].matchAll(/- "?([^\s"]+)/g)].map(([, item]) => item);

const health = (status) => ({ status: 200, json: async () => ({ status }) });

/** A browser for the page: the site's answer, and what each question to the editor gets, in order, the last repeating. */
function browser({ site = given, keyStatus = 204, editor = [health('alive')] } = {}) {
  let time = 0;
  const log = [];
  const io = {
    post: (state) => log.push(`post ${state}`),
    ask: async (ms) => {
      expect(ms).toBe(WAIT.siteMs);
      return site;
    },
    say: (text) => log.push(`say ${text}`),
    open: (to) => log.push(`open ${to}`),
    fetch: vi.fn(async (to) => {
      if (to === KEY_PATH) return { status: keyStatus };
      const next = editor.length > 1 ? editor.shift() : editor[0];
      if (next instanceof Error) throw next;
      return next;
    }),
    sleep: async (ms) => {
      time += ms;
    },
    now: () => time,
  };
  return { io, log };
}

describe('who the page takes a key from', () => {
  const site = {};
  const message = (overrides = {}) => ({ source: site, origin: SITE_ORIGINS[0], data: { type: KEY_MESSAGE, ...given }, ...overrides });

  it('is the window that holds it, at one of the site’s two addresses', () => {
    for (const origin of SITE_ORIGINS) expect(readSiteMessage(message({ origin }), site)).toEqual(given);
  });

  it.each([
    ['another window', { source: {} }],
    ['no window', { source: null }],
    ['another address of ours', { origin: 'https://coder.lab.hybridcloudworks.com' }],
    ['plain http', { origin: 'http://hybridcloudworks.com' }],
    ['a longer name', { origin: 'https://hybridcloudworks.com.evil.example' }],
    ['no address', { origin: 'null' }],
    ['another kind of message', { data: { type: 'hcw-lab', ...given } }],
    ['no message', { data: null }],
  ])('is never %s', (_name, overrides) => {
    expect(readSiteMessage(message(overrides), site)).toBeNull();
  });

  it.each([[{ key: null }], [{ key: 'short' }], [{ key: `${KEY}\r\nX: y` }], [{ key: 7 }], [{ seconds: 0 }], [{ seconds: 3601 }], [{ seconds: '60' }], [{ seconds: 1.5 }]])(
    'and a key or a time that is not one is taken as none: %j',
    (overrides) => {
      const data = { type: KEY_MESSAGE, ...given, ...overrides };
      expect(readSiteMessage(message({ data }), site)).toEqual({ key: null, seconds: 0 });
    }
  );

  it('names the same two addresses as the lab launcher and as Caddy lets frame the lab', () => {
    expect(SITE_ORIGINS).toEqual(launcher.SITE_ORIGINS);
    const framing = listIn(read('lab-host/ansible/group_vars/all.yml'), 'caddy_frame_ancestors');
    expect(framing.filter((origin) => origin.startsWith('https:'))).toEqual([...SITE_ORIGINS]);
  });
});

describe('what the page does', () => {
  it('hands the key to its own address in a header, waits for the editor, and opens it', async () => {
    const wait = { status: 502, json: async () => ({}) };
    const { io, log } = browser({ editor: [wait, new TypeError('network'), health('expired')] });

    expect(await runVisitorPage(io)).toBe('opened');

    expect(log).toEqual(['post ready', 'post opening', `say ${MESSAGES.opening}`, 'post opened', 'open /']);
    const [[to, init], ...asked] = io.fetch.mock.calls;
    expect(to).toBe('/_hcw/visitor/key');
    expect(init).toMatchObject({ method: 'POST', headers: { Authorization: `Bearer ${KEY}`, 'Hcw-Visitor-Seconds': '3000' }, redirect: 'error', cache: 'no-store' });
    expect(init.body).toBeUndefined();
    expect(asked.map(([where]) => where)).toEqual(['/healthz', '/healthz', '/healthz']);
    // The key is in one header and nowhere else: no address, no message, nothing on the page.
    expect(JSON.stringify([log, asked, to])).not.toContain('b'.repeat(22));
  });

  it.each([[{ key: null, seconds: 0 }], [null]])('opens the editor without a key in a browser that was let in before (%j)', async (site) => {
    const { io } = browser({ site });
    expect(await runVisitorPage(io)).toBe('opened');
    expect(io.fetch.mock.calls.map(([to]) => to)).toEqual(['/healthz']);
  });

  it.each([
    ['refuses it', { status: 401 }],
    ['sends it to a sign-in page', { type: 'opaqueredirect', status: 0 }],
  ])('tells a browser that has no way in what to do when the editor %s, and never opens a sign-in page', async (_name, answer) => {
    const { io, log } = browser({ site: null, editor: [answer] });
    expect(await runVisitorPage(io)).toBe('refused');
    expect(log.slice(-2)).toEqual(['post refused', `say ${MESSAGES.refused}`]);
  });

  it('does not take another page’s 200 for the editor, and stops waiting after ten minutes', async () => {
    const { io, log } = browser({ editor: [{ status: 200, json: async () => JSON.parse('<html>') }] });
    expect(await runVisitorPage(io)).toBe('unavailable');
    expect(log.at(-1)).toBe(`say ${MESSAGES.unavailable}`);
    expect(io.now()).toBeGreaterThanOrEqual(WAIT.editorMs);
  });

  it('reports only states it says it has', async () => {
    const { io, log } = browser();
    await runVisitorPage(io);
    for (const line of log.filter((entry) => entry.startsWith('post '))) expect(STATES).toContain(line.slice(5));
  });
});

describe('what a visitor reads, and what the host serves', () => {
  it('says the lab launcher’s own sentences where it can, and names no tool in the one that is new', () => {
    expect(MESSAGES.opening).toBe(launcher.MESSAGES.starting);
    expect(MESSAGES.unavailable).toBe(launcher.MESSAGES.unavailable);
    const html = read(`${PAGE_DIR}/index.html`);
    expect(html).toContain(`>${launcher.MESSAGES.checking}<`);
    for (const text of [...Object.values(MESSAGES), html.replace(/<[^>]*>/g, ' ')]) {
      expect(text).not.toMatch(/coder|caddy|docker|github|cloudflare|server|token|\bkey\b|cookie/i);
    }
  });

  it('keeps nothing: no script of the page uses storage, writes markup or logs', () => {
    for (const name of ['main.js', 'visitor.js']) {
      expect(read(`${PAGE_DIR}/${name}`)).not.toMatch(/localStorage|sessionStorage|indexedDB|document\.cookie|innerHTML|console\./);
    }
    // The page's policy allows nothing inline.
    expect(read(`${PAGE_DIR}/index.html`)).not.toMatch(/<script(?![^>]*\bsrc=)|\son[a-z]+=|<style|\sstyle=/i);
  });

  it('has the files the role installs and the paths Caddy serves, and no other', () => {
    const files = readdirSync(path.join(repoRoot, PAGE_DIR)).sort();
    expect(listIn(read('lab-host/ansible/roles/coder/vars/main.yml'), 'coder_visitor_page_files').sort()).toEqual(files);
    const served = /path (\/_hcw\/visitor\/ .+)$/m.exec(read('lab-host/ansible/roles/coder/templates/10-coder.caddy.j2'));
    expect(served[1].split(' ').map((where) => where.replace('/_hcw/visitor/', '')).filter(Boolean).sort()).toEqual(files);
  });
});
