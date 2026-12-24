/**
 * What each filter at the top of Health's Overview says (owner request 2026-12-24): always
 * Healthy, Degraded or Critical, with the figure behind it as small text. A reading still on its
 * way says Checking. One that could not be made says Degraded, never Healthy.
 *
 * The words come from the rules the cards use (signals.jsx), so a filter and its card agree.
 */
import { evaluateIdentity, verdictStatus } from './identityVerdicts';
import { alertsStatus, countStatus, readinessStatus } from './signals';
import { getAlertStatus } from './signalParts';

const CHECKING = Object.freeze({
  id: 'checking',
  label: 'Checking',
  tone: 'muted',
  help: 'The answer is on its way.',
});

const THREE_WORDS = { healthy: 'healthy', degraded: 'degraded', critical: 'critical' };

/** A shared status in the three words: not reachable is critical, not known is degraded. */
export function inThreeWords(status) {
  if (status === 'offline') return 'critical';
  return THREE_WORDS[status] ?? 'degraded';
}

const checking = { status: CHECKING, detail: '' };
const reading = (status, detail = '') => ({ system: inThreeWords(status), detail });
/** A status, with a reason in place of the figure when there was nothing to judge. */
const verdict = (status, whenUnknown) => reading(status, status === 'unknown' ? whenUnknown : '');

/** "2 open", or how many are only acknowledged, because those still count until resolved. */
function alertsDetail(alerts) {
  const inState = (state) => alerts.filter((row) => getAlertStatus(row) === state).length;
  const open = inState('open');
  const acknowledged = inState('acknowledged');
  return open === 0 && acknowledged > 0 ? `${acknowledged} acknowledged` : `${open} open`;
}

/** The three filters drawn from the ops-health snapshot. A block it does not carry was not read. */
function snapshotStates({ ops, snapshot: { readiness, alerts, operationalSignals: signals } }) {
  if (!ops.loaded) {
    const state = ops.loading ? checking : reading('unknown', 'Not read');
    return { runtime: state, alerts: state, failures: state };
  }
  const unread = reading('unknown', 'Not read');
  const failed = signals?.publishFailureCount || 0;
  return {
    runtime: verdict(readinessStatus(readiness), 'Not read'),
    alerts: alerts ? reading(alertsStatus(alerts), alertsDetail(alerts)) : unread,
    failures: signals ? reading(countStatus(failed), `${failed} failed`) : unread,
  };
}

function identityState(identity) {
  if (!identity) return checking;
  const { pass } = evaluateIdentity(identity.token, identity.admin);
  return verdict(verdictStatus(pass), 'Not read');
}

/**
 * @param {{ status: string, pending: boolean, unread: boolean }} labs the Labs check's newest
 *   result, this session's or the stored one; whether one is still on its way; and whether the
 *   stored one could not be read
 */
const labsState = ({ status, pending, unread }) =>
  pending ? checking : verdict(status, unread ? 'Not read' : 'Not run today');

/** `{ [filter id]: { system | status, detail } }`, ready for a StatusBadge. */
export const glanceStates = (page) => ({
  ...snapshotStates(page),
  identity: identityState(page.identity),
  labs: labsState(page.labs),
});
