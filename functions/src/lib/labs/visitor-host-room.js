/**
 * labs/visitor-host-room.js — is there room on the lab host for one more
 * visitor workspace? (visitor-session.js has the header that explains the
 * sessions.) Two limits are checked before a start makes anything: the
 * visitor limit, from the sessions the store holds, and the host's own
 * number, from Coder's count of everyone's workspaces.
 */
import { coderInit, coderRefusal, releaseBody } from './visitor-coder.js';
import { BUSY_WORKSPACE_STATUSES, DOOR_CODES, SESSION_STATUS } from './visitor-model.js';
import { doorRefusal } from './visitor-routes.js';
import { errorKind } from './visitor-session.js';

/** How many workspaces on the host have this status, by Coder's own count. */
async function countWorkspaces(fetchImpl, config, status) {
  const query = new URLSearchParams({ q: `status:${status}` });
  const res = await fetchImpl(
    `${config.base}/api/v2/workspaces?${query}`,
    coderInit(config, {
      method: 'GET',
      headers: { Accept: 'application/json', 'Coder-Session-Token': config.token },
    })
  );
  if (!res.ok) {
    await releaseBody(res);
    throw coderRefusal('Failed to count Coder workspaces', res.status);
  }
  const count = (await res.json())?.count;
  if (!Number.isInteger(count) || count < 0) throw new Error('Coder gave no workspace count');
  return count;
}

/**
 * How many workspaces are up or coming up on the lab host, everyone's: the
 * signed-in learners' and the visitors' alike (BUSY_WORKSPACE_STATUSES).
 * Throws when Coder refuses or gives no count, so the caller can refuse the
 * start: a host that cannot be counted is not assumed to have room.
 *
 * `config` is the STATUS token's (`readCoderConfig`, CODER_STATUS_TOKEN),
 * never the broker's. Coder leaves out of a list whatever the asking token
 * may not read and still answers 200, so a token that sees only its own
 * workspaces gives a count that is too small and looks fine. The status
 * token is the one already proved to make this read for every workspace
 * (`checkWorks` in coder-status.js, which the site's status card uses).
 * With no status token set it throws, like any other count it cannot get.
 */
export async function countBusyWorkspaces(fetchImpl, config) {
  if (!config?.token) throw new Error('No status token to count workspaces with');
  const counts = await Promise.all(
    BUSY_WORKSPACE_STATUSES.map((status) => countWorkspaces(fetchImpl, config, status))
  );
  return counts.reduce((sum, count) => sum + count, 0);
}

/**
 * The refusal for a start the lab host has no room for, or null when it has.
 *
 * The visitor limit above counts visitor sessions only. The host holds a
 * fixed number of workspaces in all (`config.max`, CODER_MAX_WORKSPACES, the
 * number the host's own set-up checks against its memory), and signed-in
 * learners use the same ones, so Coder is asked how many are up or coming up
 * before a new one is made. A count that cannot be trusted refuses the
 * start (`trustedBusyCount`): the host is not assumed to have room. Two
 * starts that read the same count at the same moment can both pass; the
 * visitor limit bounds how far over that can go.
 *
 * `countBusy` is given by whoever builds the handlers
 * (`enforceHostRoom` in visitor-session.js, which the live routes switch
 * on); without it nothing is counted and this refuses nothing.
 * `liveVisitors` is how many visitor sessions the store holds as running.
 */
async function hostRoomRefusal({ countBusy, config, context }, liveVisitors) {
  if (!countBusy) return null;
  const busy = await trustedBusyCount(countBusy, liveVisitors, context);
  if (busy === null) return doorRefusal(DOOR_CODES.coder_unavailable, 503, { 'Retry-After': '60' });
  if (busy < config.max) return null;
  context?.warn?.('visitor-session: refused a start: every workspace the lab host holds is in use');
  return doorRefusal(DOOR_CODES.host_full, 503, { 'Retry-After': '300' });
}

/**
 * Coder's count of the workspaces that are up or coming up, or null (with a
 * log line that carries no content) when there is no count to trust:
 *  - it could not be read at all;
 *  - it is lower than the visitor sessions this store itself holds as
 *    running. Each of those has a workspace, so a lower count means the
 *    token is not being shown every workspace, and "there is room" from it
 *    would mean nothing. A visitor's workspace that stopped a moment before
 *    its session's hour ended can cause the same refusal for that moment;
 *    that is the safe direction.
 */
async function trustedBusyCount(countBusy, liveVisitors, context) {
  try {
    const busy = await countBusy();
    if (busy >= liveVisitors) return busy;
    context?.warn?.('visitor-session: refused a start: the lab host counted fewer workspaces than the visitor sessions that are running');
  } catch (error) {
    context?.warn?.(`visitor-session: refused a start: the lab host's workspaces could not be counted (${errorKind(error)})`);
  }
  return null;
}

/** The refusal when there is no room for one more lab, or null: the visitor limit first, then the host as a whole. */
export async function noRoomRefusal(start, slots, maxConcurrent) {
  if (slots.length >= maxConcurrent) return doorRefusal(DOOR_CODES.capacity_full, 503);
  // `slots` holds an active session only while it is within its hour (holdsSlot).
  return hostRoomRefusal(start, slots.filter((s) => s.status === SESSION_STATUS.active).length);
}
