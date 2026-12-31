/**
 * The Test of the two visitor accounts' tokens (ADR 0065), through the same
 * route handler the Integrations page calls.
 */
import { describe, expect, it, vi } from 'vitest';
import { CODER_BASE, PLACES, accountId } from '../../../test/visitor-coder-fake.js';
import { VISITOR_PROBE_NAMES } from './coder-visitor-probe.js';
import { createConnectionProbe } from './connection-probe.js';

const ENV = { CODER_URL: CODER_BASE, CODER_BROKER_TOKEN: PLACES[0].token, CODER_BROKER_TOKEN_2: PLACES[1].token };
const member = (slot, overrides = {}) => ({ id: accountId(slot), username: PLACES[slot].account, roles: [], login_type: 'github', email: 'a@example.invalid', ...overrides });

/** Press Test: what the page is told, and what Coder was asked. */
async function press(probe, { env = ENV, status = 200, body = {} } = {}) {
  const text = JSON.stringify(body);
  const fetchImpl = vi.fn(async () => ({ ok: status < 300, status, text: async () => text, json: async () => body, headers: new Headers() }));
  const guard = { requireRole: async () => ({ user: {} }) };
  const handler = createConnectionProbe({ guard, env, readKey: (from, name) => from[name] ?? '', fetch: fetchImpl });
  const answer = await handler({ json: async () => ({ probe }), headers: new Headers() }, { log: vi.fn(), warn: vi.fn(), error: vi.fn() });
  return { told: JSON.parse(answer.body), fetchImpl };
}

describe('the Test of a visitor account’s token', () => {
  it.each(VISITOR_PROBE_NAMES.map((name, slot) => [name, slot]))('%s passes for its own place’s account, and relays nothing about it', async (name, slot) => {
    const { told, fetchImpl } = await press(name, { body: member(slot) });
    expect(told.ok).toBe(true);
    expect(JSON.stringify(told)).not.toMatch(/example\.invalid|broker-token/);
    const [[url, init]] = fetchImpl.mock.calls;
    expect(url).toBe(`${CODER_BASE}/api/v2/users/me`);
    expect(init.headers.Authorization).toBe(`Bearer ${PLACES[slot].token}`);
    expect(init.redirect).toBe('manual');
    expect(init.method ?? 'GET').toBe('GET');
  });

  it.each([
    ['the other place’s account', member(1)],
    ['an Owner', member(0, { roles: [{ name: 'owner' }] })],
    ['an account that signs in another way', member(0, { login_type: 'password' })],
    ['any page with a 200', {}],
  ])('fails for %s', async (_name, body) => {
    expect((await press('coderVisitorFirst', { body })).told.ok).toBe(false);
  });

  it('says which key is missing or refused, in words, and calls nothing without one', async () => {
    const unset = await press('coderVisitorSecond', { env: { ...ENV, CODER_BROKER_TOKEN_2: '' } });
    expect(unset.told).toMatchObject({ ok: false, code: 'INTEGRATION_NOT_CONFIGURED', error: 'No token yet: CODER-BROKER-TOKEN-2 has not been pasted on the Keys tab.' });
    expect(unset.fetchImpl).not.toHaveBeenCalled();
    expect((await press('coderVisitorFirst', { status: 401 })).told.error).toContain('Coder did not accept CODER-BROKER-TOKEN: it has expired, was deleted, or was not pasted whole');
  });
});
