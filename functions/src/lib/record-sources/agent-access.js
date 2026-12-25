/**
 * agent-access.js — may this agent key read that record source?
 *
 * An agent key is an API key an outside agent uses in place of a person's
 * sign-in. Each key has switches, one per group of admin Pages, kept on the
 * key's own record. Every record source (sources.js) names the switch of the
 * Page that owns its records (`agentSection`). A key reads a source only
 * when that switch is on. A source that names no switch is refused to every
 * key here (sources.js agentSectionOf).
 *
 * WHY A ROUTE ASKS HERE AS WELL AS IN THE ROUTE TABLE. The key guard's table
 * (agent-content/admin-access.js) opens a route by one switch. It can make
 * that switch depend on a name in the address, but it cannot ask for two
 * switches at once, and it cannot see a name carried in the request's body.
 * So a route that takes a source name asks here too, on the name the handler
 * itself read:
 *
 *   - `GET cms/records/{source}`: the table already picks the source's own
 *     switch; this is the second check.
 *   - the evidence import's list and its import: the table asks for the
 *     switch of the Page those routes belong to; this adds the switch of the
 *     Page that owns the source.
 *
 * A refusal here is written down the way the table's refusals are: one
 * `agent-content-denial` row with the reason `section-off`, the method, the
 * route as a template and the switch that was off. Where no switch could
 * have opened the source (a name that is not a source, or a source that
 * names no switch) the reason is `route-not-allowed`, the reason the table
 * writes for a route it does not open, and no switch is named. The row
 * never carries the key, the address or the request. As there
 * (agent-content/admin-key-guard.js `auditDenialRow`), the row is handed to
 * the writer and the answer does not wait for the write: a slow or failing
 * audit store must not hold up or change a refusal.
 */
import { agentSwitchesOn } from '../agent-content/agent-switches.js';
import { isAgentUser } from '../agent-content/keys.js';
import { agentSectionOf } from './sources.js';

/** What an agent key is told when its switch for a source's Page is off. */
export const SOURCE_REFUSED = 'This key may not read that source.';

/**
 * Whether the caller may not read this source. False for a person: the
 * route's own role check covers them. True for an agent key whose switch
 * for the source's Page is off, whose record cannot be found, or that names
 * something no switch opens: a name that is not a record source, or a
 * source that names no switch (sources.js agentSectionOf). Nothing is read
 * to refuse those two, because no switch on any record could change the
 * answer.
 *
 * True also when no caller is given at all. A route always has one once its
 * guard has passed, so a missing caller is a mistake in the route, and a
 * mistake must not read as "a person, let through". Nothing is written down
 * for that case: there is no key to name.
 *
 * For a refused key it has already handed the denial row to the writer when
 * it answers; it does not wait for the write to finish.
 *
 * @param {{ store: { readDoc: Function }, auditDenial?: ((entry: object) => unknown)|null }} deps
 * @param {object} user the signed-in caller, from the guard
 * @param {string} sourceId
 * @param {{ method: string, route: string }} where the route as its template, never the address
 * @returns {Promise<boolean>}
 */
export async function agentKeyIsRefused({ store, auditDenial = null }, user, sourceId, where) {
  if (!user || typeof user !== 'object') return true;
  if (!isAgentUser(user)) return false;
  const section = agentSectionOf(sourceId);
  const on = section ? await agentSwitchesOn(store, user.agent) : [];
  if (section && on.includes(section)) return false;
  writeDenial(auditDenial, {
    kind: 'agent-content-denial',
    agent: user.agent,
    outcome: 'denied',
    reason: section ? 'section-off' : 'route-not-allowed',
    surface: 'admin',
    method: where.method,
    route: where.route,
    ...(section ? { section } : {}),
  });
  return true;
}

/**
 * Whether the caller may read this source, asked quietly: the same answer
 * as agentKeyIsRefused turned round, with no denial row written. For a
 * route that did not take the source's name from the caller (the evidence
 * list reads each linked row's record): a key that never asked for the
 * source has not been refused anything, so there is nothing to write down;
 * it is simply not shown what the source holds.
 *
 * @param {{ readDoc: Function }} store
 * @param {object} user the signed-in caller, from the guard
 * @param {string} sourceId
 * @returns {Promise<boolean>}
 */
export async function agentKeyMayRead(store, user, sourceId) {
  if (!user || typeof user !== 'object') return false;
  if (!isAgentUser(user)) return true;
  const section = agentSectionOf(sourceId);
  return Boolean(section) && (await agentSwitchesOn(store, user.agent)).includes(section);
}

/** Hand a denial row to the writer, never letting the writer hold up or change the refusal. */
function writeDenial(auditDenial, row) {
  try {
    const written = auditDenial?.(row);
    if (written && typeof written.catch === 'function') written.catch(() => {});
  } catch {
    // The refusal is unchanged when the audit sink fails.
  }
}
