/**
 * The content agent's verdict (#2053): which word an agent key gets on the
 * Health page, by whether the key can be used and whether it is being
 * refused. The server's copy of the same rule is held to these words by
 * statusParity.test.js.
 */
import { describe, it, expect } from 'vitest';
import { contentAgentVerdict } from './digestVerdicts';

const NOW = Date.parse('2026-04-12T09:30:00Z');
const NO_REFUSALS = { total: 0, byReason: [], lastAt: null, bounded: false, unavailable: false };
const TWO_REFUSALS = { ...NO_REFUSALS, total: 2, byReason: [{ reason: 'wrong-key', count: 2 }] };

/** A made-up agent's block, as the ops snapshot carries one. */
const agentWith = (key, denials = NO_REFUSALS) => ({
  id: 'example',
  label: 'Example Agent',
  key: {
    present: true,
    active: true,
    lastUsedAt: '2026-04-12T08:50:00Z',
    unavailable: false,
    ...key,
  },
  sectionsOff: [],
  denials,
  lastCheckedAt: '2026-04-12T09:00:00Z',
});

const REVOKED = { active: false };
const NEVER_MADE = { present: false, active: false, lastUsedAt: null };

const verdict = (agent) => {
  const { status, summary } = contentAgentVerdict(agent, NOW);
  return { status, summary };
};

describe('contentAgentVerdict', () => {
  it('says unknown, not healthy, for a revoked key that nothing is calling', () => {
    expect(verdict(agentWith(REVOKED))).toEqual({
      status: 'unknown',
      summary: "Example Agent's key is revoked, last used 40 min ago; 0 refusals in the last day.",
    });
  });

  it('keeps degraded for a revoked key that is still being called', () => {
    expect(verdict(agentWith(REVOKED, TWO_REFUSALS))).toEqual({
      status: 'degraded',
      summary: "Example Agent's key is revoked, last used 40 min ago; 2 refusals in the last day.",
    });
  });

  it('says unknown, not healthy, for a key that was never made', () => {
    expect(verdict(agentWith(NEVER_MADE))).toEqual({
      status: 'unknown',
      summary: 'Example Agent has no key yet: nothing can call as it.',
    });
  });

  it('leaves a key in use as it was: healthy with no refusals, degraded with some', () => {
    expect(verdict(agentWith({}))).toEqual({
      status: 'healthy',
      summary: "Example Agent's key is active, last used 40 min ago; 0 refusals in the last day.",
    });
    expect(verdict(agentWith({}, TWO_REFUSALS)).status).toBe('degraded');
  });

  it('leaves "could not be read" and "could not be counted" as they were', () => {
    expect(verdict(agentWith({ present: false, active: false, unavailable: true }))).toEqual({
      status: 'unknown',
      summary: "Example Agent's key record could not be read, so its state is not known.",
    });
    const uncounted = { ...NO_REFUSALS, unavailable: true };
    expect(verdict(agentWith(REVOKED, uncounted))).toEqual({
      status: 'unknown',
      summary:
        "Example Agent's key is revoked, last used 40 min ago; its refusals could not be counted.",
    });
    expect(verdict(agentWith({}, uncounted)).status).toBe('unknown');
  });

  it('counts switches that are off in plain English: one switch, four switches', () => {
    const offs = (n) => ({
      ...agentWith({}),
      sectionsOff: Array.from({ length: n }, (_, i) => `section-${i}`),
    });
    expect(verdict(offs(1)).summary).toMatch(/ 1 switch off\.$/);
    expect(verdict(offs(4)).summary).toMatch(/ 4 switches off\.$/);
    expect(verdict(offs(0)).summary).not.toMatch(/switch/);
  });
});
