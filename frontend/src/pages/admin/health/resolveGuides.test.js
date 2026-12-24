/** The rows of "How to resolve": their state, their fix and their links. */
import { describe, expect, it, vi } from 'vitest';
import { navItemFor } from '@/config/adminNav';
import {
  agentGuides,
  alertGuide,
  archiveGuides,
  hubCauses,
  identityGuides,
  labsGuides,
  publishingGuides,
  readinessGuides,
  registryGuides,
  signalGuides,
  splitGuides,
  webAddress,
} from './resolveGuides';

vi.mock('@/lib/api', () => ({ getJSON: vi.fn(), postJSON: vi.fn(), sendJSON: vi.fn() }));

const NOW = Date.parse('2026-12-24T00:00:00Z');
const allHealthy = () => ({ status: 'healthy' });
const only = (id, status) => (probe) => ({ status: probe.id === id ? status : 'healthy' });
const signals = (over = {}) => ({ operationalSignals: { failedJobs: [], ...over } });
const problemIds = (guides) => splitGuides(guides).problems.map((row) => row.id);

const EVERY_CARD = {
  readiness: (resolve) => readinessGuides({ readiness: { missingSlugCount: 0 } }, resolve),
  publishing: (resolve) => publishingGuides({ publishingWatchdog: null }, resolve),
  signals: (resolve) => signalGuides(signals(), resolve),
  identity: identityGuides,
  registry: registryGuides,
  labs: labsGuides,
  agent: () => agentGuides({ status: 'healthy' }, { to: '/admin/agents?tab=koda' }),
  archive: () => archiveGuides({ unread: false, stalled: false }),
};

describe('every card', () => {
  it.each(Object.entries(EVERY_CARD))('%s: each row says a fix and has a link', (_, build) => {
    for (const row of build(allHealthy)) {
      expect(row.fix.length, row.id).toBeGreaterThan(20);
      expect(row.links.length + (row.checkId ? 1 : 0), row.id).toBeGreaterThan(0);
      for (const link of row.links) {
        expect(link.to ?? link.href, row.id).toMatch(/^(\/admin\/|https:\/\/)/);
        expect(link.label, row.id).toBeTruthy();
        // A link into the admin opens a Page the menu has, so a retired one fails here.
        if (link.to) expect(navItemFor(link.to.split('?')[0]), link.to).toBeTruthy();
      }
    }
  });

  it.each(Object.entries(EVERY_CARD))('%s: nothing is a problem when all is well', (_, build) => {
    expect(problemIds(build(allHealthy))).toEqual([]);
  });
});

describe('what needs fixing', () => {
  it('follows the check that covers it', () => {
    const guides = readinessGuides(
      { readiness: { missingSlugCount: 2 } },
      only('runtime-config', 'critical')
    );
    expect(problemIds(guides)).toEqual(['runtime-config', 'missing-slugs']);
  });

  it('keeps a check that has not run apart from one that failed', () => {
    const { problems, unchecked, fine } = splitGuides(labsGuides(only('labs-noop', 'unknown')));
    expect([problems, unchecked, fine].map((rows) => rows.map((row) => row.id))).toEqual([
      [],
      ['labs-noop'],
      ['labs-unauth'],
    ]);
  });

  it.each([
    [{ oldestStagedHours: 73 }, 'waiting-to-go-live'],
    [{ oldestStagedHours: null }, 'waiting-to-go-live'],
    [{ openAlertAgeHours: 25 }, 'open-alert-age'],
    [{ failedJobs: [{ id: 'j' }] }, 'failed-jobs'],
    [{ jobs24h: { failed: 1 } }, 'failed-jobs'],
    [{ failedJobsUnavailable: true }, 'jobs-unread'],
  ])('reads the signals %o as %s', (over, id) => {
    expect(problemIds(signalGuides(signals(over), allHealthy))).toEqual([id]);
  });

  it('reads pieces stuck after publishing, and an archive that stopped', () => {
    expect(
      problemIds(publishingGuides({ publishingWatchdog: { stagedTooLongCount: 1 } }, allHealthy))
    ).toEqual(['published-not-live']);
    expect(problemIds(archiveGuides({ unread: false, stalled: true }))).toEqual(['archive']);
    expect(problemIds(archiveGuides({ unread: true, stalled: false }))).toEqual(['archive']);
  });
});

describe('the reviewer digest', () => {
  const at = (hour) => Date.parse(`2026-12-24T${hour}:00:00Z`);
  const statusAt = (digest, now) =>
    readinessGuides({ readiness: {}, digest }, allHealthy, now).find(
      (row) => row.id === 'reviewer-digest'
    ).status;

  it.each([
    ['written today', { digestDate: '2026-12-24', totalQueued: 0 }, '09', 'healthy'],
    ['not due yet', { digestDate: '2026-12-24' }, '03', 'healthy'],
    ['day opened by another timer, digest late', { digestDate: '2026-12-24' }, '09', 'degraded'],
    [
      'yesterday’s, after today’s was due',
      { digestDate: '2026-12-23', totalQueued: 4 },
      '09',
      'degraded',
    ],
    ['none at all', null, '09', 'unknown'],
  ])('%s', (_, digest, hour, status) => {
    expect(statusAt(digest, at(hour))).toBe(status);
  });
});

describe('alertGuide', () => {
  it('reads an alert that carries no lists, or lists of the wrong shape', () => {
    expect(alertGuide({ alertType: 'link_rot_detected', sampleBroken: 'x' }).items).toEqual([]);
    expect(alertGuide({ alertType: 'toString' }).fix).toBe(alertGuide(null).fix);
  });

  it('gives only the advice for the kind of link the alert names', () => {
    const fixFor = (...kinds) =>
      alertGuide({
        alertType: 'link_rot_detected',
        sampleBroken: kinds.map((kind) => ({ kind, url: 'https://a.example.test/' })),
      }).fix;
    expect(fixFor('page')).toMatch(/your own pages/);
    expect(fixFor('page')).not.toMatch(/another site/);
    expect(fixFor('source')).toMatch(/another site/);
    expect(fixFor('source')).not.toMatch(/your own pages/);
    // Both kinds, and an alert that does not say, get both.
    for (const fix of [fixFor('source', 'page'), fixFor(undefined), fixFor()]) {
      expect(fix).toMatch(/your own pages.*another site/);
    }
    // More are broken than the alert lists, so the rest may be of the other kind.
    const listed = [{ kind: 'source', url: 'https://a.example.test/' }];
    expect(
      alertGuide({ alertType: 'link_rot_detected', brokenCount: 2, sampleBroken: listed }).fix
    ).toMatch(/your own pages/);
  });

  it('counts what it does not list, and nothing when all are listed', () => {
    const ids = (n) => Array.from({ length: n }, (_, i) => `p${i}`);
    const cut = alertGuide({ sampleStagedIds: ids(24) });
    expect([cut.items.length, cut.more]).toEqual([20, 4]);
    expect(alertGuide({ sampleStagedIds: ids(10), stagedTooLongCount: 13 }).more).toBe(3);
    expect(alertGuide({ sampleStagedIds: ids(2), stagedTooLongCount: 2 }).more).toBe(0);
  });
});

describe('webAddress', () => {
  it('accepts http and https only', () => {
    expect(webAddress('https://a.example.test/x')).toBe('https://a.example.test/x');
    for (const bad of ['javascript:alert(1)', 'data:text/html,x', '/relative', '', null]) {
      expect(webAddress(bad)).toBeNull();
    }
  });
});

describe('hubCauses', () => {
  const beating = { pulse: { lastBeatAt: new Date(NOW).toISOString() }, now: NOW };
  const probes = [
    { id: 'a', label: 'A' },
    { id: 'b', label: 'B' },
  ];
  const resolve = only('a', 'critical');

  it('names only the checks at the Hub’s word', () => {
    expect(hubCauses(beating, 'critical', resolve, probes)).toEqual([
      { id: 'a', label: 'A', to: '/admin/health?tab=checks&check=a' },
    ]);
  });

  it('names none while all is well, or while the pulse is late', () => {
    expect(hubCauses(beating, 'healthy', resolve, probes)).toEqual([]);
    const late = { pulse: { lastBeatAt: new Date(NOW - 36e5).toISOString() }, now: NOW };
    expect(hubCauses(late, 'offline', only('a', 'offline'), probes)).toEqual([]);
  });
});
