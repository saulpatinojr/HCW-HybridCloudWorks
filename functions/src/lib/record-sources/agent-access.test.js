/**
 * May this agent key read that record source (agent-access.js)? What must
 * hold: a person is never asked; a key reads a source only when the switch
 * for the Page that owns it is on, by the key's own record; anything unsure
 * is refused; and each refusal is written down without the key or the
 * address.
 */
import { describe, it, expect, vi } from 'vitest';
import { AGENT_USER, defaultCapabilities } from '../agent-content/keys.js';
import { SOURCE_REFUSED, agentKeyIsRefused } from './agent-access.js';
import { RECORD_SOURCES } from './sources.js';

const WHERE = Object.freeze({ method: 'GET', route: 'cms/records/{source}' });

/** A store holding one agent key's record with these switches, or no record at all. */
function storeWith(switches) {
  const record = switches
    ? { id: 'agent_content_key:koda', capabilities: { ...defaultCapabilities(), ...switches } }
    : null;
  return {
    readDoc: vi.fn(async (container, id) =>
      container === 'admin_config' && record && id === record.id ? record : null
    ),
  };
}

describe('agentKeyIsRefused', () => {
  it('never asks about a person, and reads nothing for one', async () => {
    const store = storeWith({ 'admin.pipeline': false, 'admin.spotlight': false });
    const auditDenial = vi.fn();
    for (const user of [{ oid: 'person-1' }, { oid: 'person-2', agent: '' }, {}]) {
      expect(await agentKeyIsRefused({ store, auditDenial }, user, 'content', WHERE)).toBe(false);
    }
    expect(store.readDoc).not.toHaveBeenCalled();
    expect(auditDenial).not.toHaveBeenCalled();
  });

  it('refuses when no caller is given at all, instead of taking that for a person', async () => {
    const store = storeWith({ 'admin.pipeline': true, 'admin.spotlight': true });
    const auditDenial = vi.fn();
    for (const user of [undefined, null, '', 0, 'person-1']) {
      expect(await agentKeyIsRefused({ store, auditDenial }, user, 'content', WHERE), String(user)).toBe(true);
    }
    // There is no key to name, so nothing is read and nothing is written down.
    expect(store.readDoc).not.toHaveBeenCalled();
    expect(auditDenial).not.toHaveBeenCalled();
  });

  it('lets a key read each source whose own switch is on', async () => {
    const auditDenial = vi.fn();
    for (const source of RECORD_SOURCES) {
      const store = storeWith({ [source.agentSection]: true });
      const refused = await agentKeyIsRefused({ store, auditDenial }, AGENT_USER, source.id, WHERE);
      expect(refused, source.id).toBe(false);
    }
    expect(auditDenial).not.toHaveBeenCalled();
  });

  it('refuses a key each source whose own switch is off, and writes the refusal down', async () => {
    for (const source of RECORD_SOURCES) {
      const store = storeWith({ [source.agentSection]: false });
      const auditDenial = vi.fn();
      const refused = await agentKeyIsRefused({ store, auditDenial }, AGENT_USER, source.id, WHERE);
      expect(refused, source.id).toBe(true);
      expect(auditDenial, source.id).toHaveBeenCalledTimes(1);
      expect(auditDenial).toHaveBeenCalledWith({
        kind: 'agent-content-denial',
        agent: 'koda',
        outcome: 'denied',
        reason: 'section-off',
        surface: 'admin',
        method: 'GET',
        route: 'cms/records/{source}',
        section: source.agentSection,
      });
    }
  });

  it('asks for the source’s own switch, not another Page’s', async () => {
    // Spotlight on, Pipeline off: talks and certifications are read, live pieces are not.
    const store = storeWith({ 'admin.spotlight': true, 'admin.pipeline': false });
    const deps = { store, auditDenial: vi.fn() };
    expect(await agentKeyIsRefused(deps, AGENT_USER, 'speaking', WHERE)).toBe(false);
    expect(await agentKeyIsRefused(deps, AGENT_USER, 'certifications', WHERE)).toBe(false);
    expect(await agentKeyIsRefused(deps, AGENT_USER, 'content', WHERE)).toBe(true);
  });

  it('refuses a key whose record cannot be found, and a key that names no record source', async () => {
    const auditDenial = vi.fn();
    expect(await agentKeyIsRefused({ store: storeWith(null), auditDenial }, AGENT_USER, 'speaking', WHERE)).toBe(true);
    expect(auditDenial).toHaveBeenLastCalledWith(expect.objectContaining({ reason: 'section-off' }));

    const store = storeWith({});
    for (const name of ['labs', 'constructor', 'toString', '__proto__', '']) {
      expect(await agentKeyIsRefused({ store, auditDenial }, AGENT_USER, name, WHERE), name).toBe(true);
      const row = auditDenial.mock.calls.at(-1)[0];
      expect(row.reason, name).toBe('route-not-allowed');
      // The name that was asked for is not written down, and no switch is named.
      expect(row, name).not.toHaveProperty('section');
      expect(JSON.stringify(row), name).not.toContain('labs');
    }
    // Nothing was read to refuse a name that is not a source.
    expect(store.readDoc).not.toHaveBeenCalled();
  });

  it('still refuses when the refusal cannot be written down, or when no writer is given', async () => {
    const store = storeWith({ 'admin.pipeline': false });
    const failing = vi.fn(async () => {
      throw new Error('the audit store is down');
    });
    expect(await agentKeyIsRefused({ store, auditDenial: failing }, AGENT_USER, 'content', WHERE)).toBe(true);
    expect(await agentKeyIsRefused({ store }, AGENT_USER, 'content', WHERE)).toBe(true);
    expect(await agentKeyIsRefused({ store, auditDenial: null }, AGENT_USER, 'content', WHERE)).toBe(true);
  });

  it('does not wait for the denial row to be written before it refuses', async () => {
    const store = storeWith({ 'admin.pipeline': false });
    // A writer that never finishes: the refusal must still come back.
    const never = vi.fn(() => new Promise(() => {}));
    expect(await agentKeyIsRefused({ store, auditDenial: never }, AGENT_USER, 'content', WHERE)).toBe(true);
    expect(never).toHaveBeenCalledTimes(1);
  });

  it('still refuses when the writer throws at once', async () => {
    const store = storeWith({ 'admin.pipeline': false });
    const throwing = vi.fn(() => {
      throw new Error('the audit store is down');
    });
    expect(await agentKeyIsRefused({ store, auditDenial: throwing }, AGENT_USER, 'content', WHERE)).toBe(true);
  });

  it('has one sentence for the answer, which names neither the key nor the source', () => {
    expect(SOURCE_REFUSED).toBe('This key may not read that source.');
  });
});
