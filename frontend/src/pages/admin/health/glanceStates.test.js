import { describe, expect, it } from 'vitest';
import { glanceStates, inThreeWords } from './glanceStates';

const PASSING = {
  token: {
    audienceMatches: true,
    hasAdminRole: true,
    hasRequiredScope: true,
    versionMatches: true,
  },
  admin: { isAdmin: true, uidMatchesToken: true },
};
const SNAPSHOT = {
  readiness: { functionsConfigured: true },
  alerts: [],
  operationalSignals: { publishFailureCount: 0 },
};
const states = ({ snapshot, ...over } = {}) =>
  glanceStates({
    ops: { loaded: true, loading: false },
    snapshot: { ...SNAPSHOT, ...snapshot },
    identity: PASSING,
    labs: { status: 'healthy', pending: false },
    ...over,
  });

describe('what each filter says', () => {
  it('is Healthy on all five when nothing is wrong, the counts included', () => {
    expect(states()).toEqual({
      runtime: { system: 'healthy', detail: '' },
      alerts: { system: 'healthy', detail: '0 open' },
      failures: { system: 'healthy', detail: '0 failed' },
      identity: { system: 'healthy', detail: '' },
      labs: { system: 'healthy', detail: '' },
    });
  });

  it.each([
    ['runtime', { snapshot: { readiness: { functionsConfigured: false } } }, 'critical', ''],
    ['runtime', { snapshot: { readiness: null } }, 'degraded', 'Not read'],
    [
      'alerts',
      { snapshot: { alerts: [{ status: 'open' }, { status: 'resolved' }] } },
      'degraded',
      '1 open',
    ],
    [
      'alerts',
      { snapshot: { alerts: [{ status: 'open', severity: 'critical' }] } },
      'critical',
      '1 open',
    ],
    [
      'alerts',
      { snapshot: { alerts: [{ status: 'acknowledged' }] } },
      'degraded',
      '1 acknowledged',
    ],
    [
      'failures',
      { snapshot: { operationalSignals: { publishFailureCount: 2 } } },
      'degraded',
      '2 failed',
    ],
    ['alerts', { snapshot: { alerts: undefined } }, 'degraded', 'Not read'],
    ['failures', { snapshot: { operationalSignals: undefined } }, 'degraded', 'Not read'],
    ['labs', { labs: { status: 'unknown', unread: true } }, 'degraded', 'Not read'],
    [
      'identity',
      { identity: { ...PASSING, admin: { ...PASSING.admin, isAdmin: false } } },
      'critical',
      '',
    ],
    ['identity', { identity: { token: null, admin: null } }, 'degraded', 'Not read'],
    ['labs', { labs: { status: 'critical', pending: false } }, 'critical', ''],
    ['labs', { labs: { status: 'unknown', pending: false } }, 'degraded', 'Not run today'],
  ])('%s with %j is %s', (id, over, system, detail) => {
    expect(states(over)[id]).toEqual({ system, detail });
  });

  it('says Checking while a reading is on its way', () => {
    const waiting = states({
      ops: { loaded: false, loading: true },
      identity: null,
      labs: { status: 'unknown', pending: true },
    });
    for (const state of Object.values(waiting)) expect(state.status.label).toBe('Checking');
  });

  it('never says Healthy for a snapshot that could not be read', () => {
    const { runtime, alerts, failures } = states({ ops: { loaded: false, loading: false } });
    for (const state of [runtime, alerts, failures]) {
      expect(state).toEqual({ system: 'degraded', detail: 'Not read' });
    }
  });

  it('has only three words for any status', () => {
    expect(
      ['healthy', 'degraded', 'critical', 'offline', 'unknown', 'new'].map(inThreeWords)
    ).toEqual(['healthy', 'degraded', 'critical', 'critical', 'degraded', 'degraded']);
  });
});
