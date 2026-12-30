/**
 * Which kept reminder rows a caller may not see (#1886).
 *
 * AN AGENT KEY. A provider's
 * rows name records on the Page they come from (an Ambassador row names a
 * program and its dates), so they are shown to a key only while its own
 * switch for that Page is on (each key's switches are on its own record), the same rule the Pipeline uses for `originRef`
 * (page-links/origin-ref.js). A missing key record, or an agent id that is not
 * on the list of keys, fails closed (every provider row hidden).
 *
 * A PERSON. The route's own role check covers them, except for the rows of a
 * Page that is the owner's alone (`ownerOnly`, the Cert tracker): those are
 * shown only to the owner's role. A caller whose role is not given does not
 * see them.
 */
import { isAgentUser } from '../agent-content/keys.js';
import { agentSwitchesOn } from '../agent-content/agent-switches.js';
import { satisfiesRole } from '../auth/roles.js';
import { PROVIDED_ROWS } from './settings.js';
import { REMINDER_SOURCE_PREFIX } from '../timers/reminders.js';

const OWNER_ROLE = 'super_admin';
const OWNER_ONLY_PREFIXES = PROVIDED_ROWS.filter(({ ownerOnly }) => ownerOnly).map(({ prefix }) => prefix);

/**
 * The id prefixes of the rows this caller may not see; none for the owner.
 *
 * @param {{ user?: object|null, role?: string|null }} auth the role guard's answer
 */
export async function hiddenReminderPrefixes(store, { user = null, role = null }) {
  if (!isAgentUser(user)) return satisfiesRole(role, OWNER_ROLE) ? [] : OWNER_ONLY_PREFIXES;
  const on = await agentSwitchesOn(store, user.agent);
  return PROVIDED_ROWS.filter(({ agentSection }) => !on.includes(agentSection)).map(({ prefix }) => prefix);
}

/** Whether a row id starts with one of `prefixes`. */
export const isHiddenReminderId = (id, prefixes) =>
  prefixes.length > 0 && typeof id === 'string' && prefixes.some((prefix) => id.startsWith(prefix));

/** An alert-log entry sent for a hidden row (its source is `reminder:<row id>`). */
export const isHiddenReminderAlert = (alert, prefixes) =>
  typeof alert?.source === 'string' &&
  alert.source.startsWith(REMINDER_SOURCE_PREFIX) &&
  isHiddenReminderId(alert.source.slice(REMINDER_SOURCE_PREFIX.length), prefixes);
