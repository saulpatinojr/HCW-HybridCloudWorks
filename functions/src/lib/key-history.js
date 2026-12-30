/**
 * key-history.js — API keys in the Change history of Platform settings: which
 * audit rows are about a key, who may see them, and what a row says.
 *
 * The rows are written where the change is made: a save by admin-secrets.js,
 * through `recordKeySaved`, an activation and its switch by secret-activation/handlers.js, and the
 * labs' status token by labs/coder-automation.js. None of them holds a value.
 */
import { isAgentUser } from './agent-content/keys.js';
import { recordMutationAudit } from './audit.js';
import { satisfiesRole } from './auth/roles.js';

/** The name these rows go by in the history's `?setting=` filter and answers. */
export const KEYS_SETTING = 'keys';

export const SECRET_SAVED_ACTION = 'secret_saved';

/** One row for one saved key: which and who, never the value. A failed write is only logged (audit.js). */
export const recordKeySaved = (store) => ({ name, generated, actor, context }) =>
  recordMutationAudit(store, {
    action: SECRET_SAVED_ACTION,
    actor,
    resource: `secret_state:${name}`,
    details: { secret: name, generated },
    context,
  });

/** What an activation came to, in the words the page uses. */
const RESULTS = Object.freeze({
  active: 'accepted',
  rejected: 'refused',
  unreachable: 'no answer, nothing changed',
  overtaken: 'overtaken, nothing changed',
  'not-recorded': 'not recorded, nothing changed',
});

/** The key a row is about: named in its details, or in `resource` as `secret_state:NAME`. */
const keyOf = ({ details, resource }) => details?.secret ?? String(resource ?? '').split('secret_state:')[1];

const activation = ({ details = {}, ...row }) => ({
  key: keyOf(row),
  change: 'activation',
  result: RESULTS[details.result],
  // Whether a service confirmed it. A refusal is a service's answer, or the shape check's, and says so itself.
  checkedByService: details.result === 'active' ? details.checkedByService : undefined,
  // Said only when it happened: on every other row it would be noise.
  usingEarlierKey: details.heldPrevious || undefined,
  serviceStatus: details.providerStatus ?? undefined,
});

/** Audit action → the row's summary. "Asked for" rows are left out: how the attempt ended is its own row. */
const SUMMARIES = Object.freeze({
  [SECRET_SAVED_ACTION]: (row) => ({ key: keyOf(row), change: row.details?.generated ? 'generated and saved' : 'saved' }),
  secret_activation_finished: activation,
  secret_activation_switch: ({ after }) => ({ change: 'immediate activation', on: after?.enabled }),
  coder_status_token_rotated: (row) => ({ key: keyOf(row), change: 'renewed by the lab host' }),
});

export const KEY_AUDIT_ACTIONS = Object.freeze(Object.keys(SUMMARIES));

/**
 * The Keys tab's own rule: a super admin, and never an agent key, whatever
 * its switches. The history itself is open to editors.
 */
export const maySeeKeyHistory = (auth) =>
  Boolean(auth?.user) && !isAgentUser(auth.user) && satisfiesRole(auth.role, 'super_admin');

/** The actions one read lists: a setting's own rows, the keys' rows, or both when nothing was picked. */
export function historyActions(settingAction, { setting, withKeys }) {
  if (setting === KEYS_SETTING) return [...KEY_AUDIT_ACTIONS];
  return withKeys && !setting ? [settingAction, ...KEY_AUDIT_ACTIONS] : [settingAction];
}

const isScalar = (value) => ['string', 'number', 'boolean'].includes(typeof value);

/** A key row's summary, scalars only, or null for a row about something else. */
export function keySummary(row) {
  if (!KEY_AUDIT_ACTIONS.includes(row?.action)) return null;
  const summary = SUMMARIES[row.action](row);
  return Object.fromEntries(Object.entries(summary).filter(([, value]) => isScalar(value)));
}
