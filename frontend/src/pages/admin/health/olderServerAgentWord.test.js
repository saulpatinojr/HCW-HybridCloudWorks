/**
 * TEMPORARY, with olderServerAgentWord.js (#2053): delete both once a server
 * deploy contains the Content agent verdict change.
 *
 * Until then the health pulse on the older server keeps storing the word
 * Healthy for a key that was never made, or was revoked and is not being
 * called. These tests hold that the Checks tab shows Unknown for such a
 * stored result everywhere it is read (the check's card, the count strip,
 * the Hub's one word and the Report tab's text), and changes nothing else.
 *
 * The sentences are the server's own: each stored result here is built from
 * the pulse's check, with the word the older server gave it.
 */
import { describe, it, expect, vi } from 'vitest';

vi.mock('@/lib/api', () => ({ getJSON: vi.fn(), postJSON: vi.fn(), sendJSON: vi.fn() }));
vi.mock('@/lib/adminSettings', () => ({
  getSessionizeSpeakerId: async () => 'speaker-42',
  DEFAULT_SESSIONIZE_SPEAKER_ID: 'default-speaker',
}));
vi.mock('@/lib/publicApi', () => ({ fetchCloudPricing: vi.fn() }));

import { hubStatus } from '@/lib/status';
import { PROBES, probeReportLines, resolveProbe } from './probeRegistry';
import { summarizeProbes } from './ProbeCards';
import { normalizeStored } from './probeStore';
import { withoutOlderServerHealthy } from './olderServerAgentWord';
import { checkContentAgent } from '../../../../../functions/src/lib/health/pulse-checks.js';

const NOW = Date.parse('2026-10-08T12:02:00.000Z');
const minutesAgo = (n) => new Date(NOW - n * 60 * 1000).toISOString();

const PROBE = PROBES.find((probe) => probe.id === 'content-agent');
const PULSE = { lastBeatAt: minutesAgo(2), intervalMs: 300000, lateAfterMs: 900000 };

const NO_REFUSALS = { total: 0, byReason: [], lastAt: null, bounded: false, unavailable: false };
const ONE_REFUSAL = { ...NO_REFUSALS, total: 1, byReason: [{ reason: 'wrong-key', count: 1 }] };

/** A made-up snapshot with Koda's block, read `readMinutesAgo` minutes ago. */
const snapshotWith = (key, denials = NO_REFUSALS, readMinutesAgo = 10) => ({
  agent: {
    id: 'koda',
    label: 'Koda',
    key: {
      present: true,
      active: true,
      lastUsedAt: minutesAgo(40),
      unavailable: false,
      ...key,
    },
    sectionsOff: [],
    denials,
    lastCheckedAt: minutesAgo(readMinutesAgo),
  },
});

const REVOKED = { active: false };
const NEVER_MADE = { present: false, active: false, lastUsedAt: null };

/** The page's own state: a snapshot it read, or none yet. */
const pageWith = (snapshot) => ({ snapshot, ops: { loaded: Boolean(snapshot), error: '' } });

/**
 * What the pulse stored for a snapshot, `at` minutes ago. `olderWord` is the
 * word the server as deployed before #2053 gave it; left out, it is the word
 * the server gives today.
 */
function storedByPulse(snapshot, { at = 2, olderWord } = {}) {
  const verdict = checkContentAgent(snapshot, NOW - at * 60 * 1000);
  return {
    'content-agent': normalizeStored('content-agent', {
      status: olderWord ?? verdict.status,
      summary: verdict.summary,
      checkedAt: minutesAgo(at),
      checkedBy: 'pulse',
    }),
  };
}

/** The four places the resolved result is read, for one page state and one stored result. */
function everywhere(ctx, stored) {
  const resolve = (probe) => resolveProbe(probe, ctx, {}, stored, NOW);
  const shown = resolve(PROBE);
  return {
    card: shown.status,
    sentence: shown.summary,
    by: shown.checkedBy ?? null,
    counts: summarizeProbes([PROBE], resolve),
    hub: hubStatus(PULSE, [resolve(PROBE).status], NOW),
    report: probeReportLines([PROBE], resolve, { pulse: PULSE, now: NOW }).find((line) =>
      line.startsWith('- Content agent')
    ),
  };
}

const countsOf = (status) => ({
  offline: 0,
  critical: 0,
  degraded: 0,
  healthy: 0,
  unknown: 0,
  [status]: 1,
});

describe('a Healthy the older server stored for a key that cannot be used', () => {
  it('shows Unknown for a revoked, quiet key in the card, the counts, the Hub word and the report', () => {
    const snapshot = snapshotWith(REVOKED);
    const seen = everywhere(pageWith(snapshot), storedByPulse(snapshot, { olderWord: 'healthy' }));
    // The stored result is the newer one, so it is the one shown: the pulse's sentence, not the page's.
    expect(seen.by).toBe('pulse');
    expect(seen.sentence).toBe(
      "Koda's key is revoked, last used 38 min ago; 0 refusals in the last day."
    );
    expect(seen.card).toBe('unknown');
    expect(seen.counts).toEqual(countsOf('unknown'));
    expect(seen.hub).toBe('unknown');
    expect(seen.report).toBe(
      `- Content agent (Koda): Unknown (${minutesAgo(2)}, by the pulse) — Koda's key is revoked, last used 38 min ago; 0 refusals in the last day.`
    );
  });

  it('shows Unknown for a key that was never made, in all four', () => {
    const snapshot = snapshotWith(NEVER_MADE);
    const seen = everywhere(pageWith(snapshot), storedByPulse(snapshot, { olderWord: 'healthy' }));
    expect(seen.sentence).toBe('Koda has no key yet: nothing can call as it.');
    expect(seen.card).toBe('unknown');
    expect(seen.counts).toEqual(countsOf('unknown'));
    expect(seen.hub).toBe('unknown');
    expect(seen.report).toContain('Content agent (Koda): Unknown (');
  });

  it('shows Unknown even when the page has no snapshot of its own to compare with', () => {
    const stored = storedByPulse(snapshotWith(REVOKED), { olderWord: 'healthy' });
    expect(everywhere(pageWith(null), stored).card).toBe('unknown');
  });

  it('says "last Unknown", not "last Healthy", once that stored result is stale', () => {
    const snapshot = snapshotWith(REVOKED, NO_REFUSALS, 50);
    const stored = storedByPulse(snapshot, { at: 40, olderWord: 'healthy' });
    expect(resolveProbe(PROBE, pageWith(null), {}, stored, NOW)).toMatchObject({
      status: 'unknown',
      stale: true,
      lastStatus: 'unknown',
    });
  });
});

describe('everything else the pulse stored is shown as it was stored', () => {
  it('keeps Healthy for a key in use, in all four', () => {
    const snapshot = snapshotWith({});
    const seen = everywhere(pageWith(snapshot), storedByPulse(snapshot));
    expect(seen.sentence).toBe(
      "Koda's key is active, last used 38 min ago; 0 refusals in the last day."
    );
    expect(seen.card).toBe('healthy');
    expect(seen.counts).toEqual(countsOf('healthy'));
    expect(seen.hub).toBe('healthy');
    expect(seen.report).toContain('Content agent (Koda): Healthy (');
  });

  it('never softens a stored Degraded: a revoked key that is still being called', () => {
    const snapshot = snapshotWith(REVOKED, ONE_REFUSAL);
    const seen = everywhere(pageWith(snapshot), storedByPulse(snapshot));
    expect(seen.sentence).toContain("Koda's key is revoked");
    expect(seen.card).toBe('degraded');
    expect(seen.counts).toEqual(countsOf('degraded'));
    expect(seen.hub).toBe('degraded');
    expect(seen.report).toContain('Content agent (Koda): Degraded (');
  });

  it('keeps the newer Healthy when the key was made active again after the page read its snapshot', () => {
    // The page's snapshot still shows the key revoked; the pulse has seen the new key since.
    const stored = storedByPulse(snapshotWith({}));
    const seen = everywhere(pageWith(snapshotWith(REVOKED)), stored);
    expect(seen.sentence).toContain("Koda's key is active");
    expect(seen.card).toBe('healthy');
  });

  it('touches only a healthy word, and only these two sentences', () => {
    const same = (result) => expect(withoutOlderServerHealthy(result)).toBe(result);
    same({ status: 'healthy', summary: "Koda's key is active, never used; 0 refusals." });
    same({ status: 'critical', summary: "Koda's key is revoked, never used; 0 refusals." });
    same({ status: 'unknown', summary: 'Koda has no key yet: nothing can call as it.' });
    same({ status: 'healthy', summary: '' });
    same({ status: 'healthy' });
    expect(withoutOlderServerHealthy(null)).toBeNull();
    expect(
      withoutOlderServerHealthy({
        status: 'healthy',
        summary: 'The content agent has no key yet: nothing can call as it.',
        checkedBy: 'pulse',
      })
    ).toEqual({
      status: 'unknown',
      summary: 'The content agent has no key yet: nothing can call as it.',
      checkedBy: 'pulse',
    });
  });

  it('is asked for by the Content agent check alone', () => {
    expect(PROBES.filter((probe) => probe.settle).map((probe) => probe.id)).toEqual([
      'content-agent',
    ]);
  });
});
