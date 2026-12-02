/**
 * host-routes-context.test.js — the podcast host routes log through the
 * Functions host's real InvocationContext without throwing (#1963).
 *
 * The context's log methods read private state, so one taken off the context
 * and called on its own throws a TypeError. The routes used to hand the cache
 * `context.log` on its own; a cache read or write that failed then threw in
 * place of serving the live answer. A plain `vi.fn()` logger cannot show that,
 * so these tests build the real context from the installed package.
 */
import { describe, it, expect, vi } from 'vitest';
import { InvocationContext } from '@azure/functions';
import { getHostOverview, getHostStats } from './host-routes.js';

const realContext = (lines) =>
  new InvocationContext({
    invocationId: 'inv-example',
    functionName: 'cmsPodcastHost',
    logHandler: (level, ...args) => lines.push([level, ...args]),
  });

/** A Podbean client whose every call is refused; the reads record the refusal and carry on. */
const refusingClient = () =>
  new Proxy({}, { get: () => vi.fn(async () => { throw Object.assign(new Error('refused'), { code: 'EXAMPLE' }); }) });

/** A store whose cache read and cache write both fail, so the cache code logs. */
const failingStore = () => ({
  readDoc: vi.fn(async () => { throw Object.assign(new Error('down'), { code: 'ECONNRESET' }); }),
  upsertDoc: vi.fn(async () => { throw Object.assign(new Error('down'), { code: 'ECONNRESET' }); }),
  queryDocs: vi.fn(async () => []),
});

const deps = () => ({
  guard: { requireRole: vi.fn(async () => ({ user: { id: 'editor-1', role: 'editor' } })) },
  store: failingStore(),
  now: () => new Date('2026-10-13T15:30:00.000Z'),
  hostConfigured: () => ({ ok: true }),
  hostClient: refusingClient,
});

const request = (query = {}) => ({ query: new URLSearchParams(query) });
const logged = (lines) => lines.map((line) => line.slice(1).join(' '));

describe('the podcast host routes, with the host’s real invocation context', () => {
  it('proves the fault this guards against: the context’s `log`, taken off it, throws', () => {
    const detached = realContext([]).log;
    expect(() => detached('x')).toThrow();
  });

  it('overview: a cache that cannot be read or written is logged, and the live answer is served', async () => {
    const lines = [];
    const response = await getHostOverview(deps(), request(), realContext(lines));
    expect(response.status).toBe(200);
    expect(JSON.parse(response.body)).toMatchObject({ success: true, configured: true, cached: false });
    const text = logged(lines);
    expect(text.some((line) => line.includes('cache read failed (ECONNRESET)'))).toBe(true);
    expect(text.some((line) => line.includes('cache write failed (ECONNRESET)'))).toBe(true);
    expect(lines.some(([level]) => level === 'error')).toBe(false);
  });

  it('stats: a cache that cannot be read or written is logged, and the live answer is served', async () => {
    const lines = [];
    const response = await getHostStats(deps(), request({ range: '30d' }), realContext(lines));
    expect(response.status).toBe(200);
    expect(JSON.parse(response.body)).toMatchObject({ success: true, configured: true, cached: false });
    const text = logged(lines);
    expect(text.some((line) => line.includes('cache read failed (ECONNRESET)'))).toBe(true);
    expect(text.some((line) => line.includes('cache write failed (ECONNRESET)'))).toBe(true);
    expect(lines.some(([level]) => level === 'error')).toBe(false);
  });
});
