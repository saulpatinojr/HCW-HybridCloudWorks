/**
 * labs/visitor-cleanup.js — the Coder half of ending a visitor session
 * (visitor-end.js has the rest; visitor-session.js has the header that
 * explains the sessions): delete the visitor's key, then the workspace, and
 * say what Coder confirmed.
 */
import { wrongAccount } from './visitor-account.js';
import { placeConfig } from './visitor-model.js';
import { deleteWorkspaceCall, readVisitorWorkspace } from './visitor-coder.js';
import { deleteKeyCall, findVisitorKey } from './visitor-key.js';

/**
 * End the key first and the workspace second (ADR 0065): from the moment the
 * key is gone every new request with it is refused, while a workspace takes a
 * while to delete. A key that could not be deleted does not hold up the
 * workspace, because without its workspace the key opens nothing.
 *
 * Everything is asked with the token of the slot the session held. A slot
 * whose place has no token now cannot be cleaned: the session waits, and is
 * tried again when there is one. An answer that a thing is not there counts
 * only from the place's own account, which is asked once when it matters.
 *
 * @returns {Promise<{ key: Half, workspace: Half }>} each half is
 *   `{ gone, word, by?, id? }`: whether Coder has confirmed it is gone, a short
 *   safe word for the log, what confirmed it on this try, and the id the record
 *   had or a lookup found
 */
export async function cleanUpCoder(fetchImpl, config, session) {
  const place = placeConfig(config, session.slot);
  let whose;
  const trusted = async (half) => {
    if (!NOT_THERE.includes(half.by)) return half;
    whose ??= wrongAccount(fetchImpl, place);
    const wrong = await whose;
    return wrong ? { gone: false, word: wrong } : half;
  };
  const key = await trusted(await endKey(fetchImpl, place, session));
  const workspace = await trusted(await endWorkspace(fetchImpl, place, session));
  return { key, workspace };
}

/** What confirms a half when all Coder said is 404. */
const NOT_THERE = ['gone', 'not found'];

const DONE = Object.freeze({ gone: true, word: 'done' });
const NONE = Object.freeze({ gone: true, word: 'none' });
const UNCONFIGURED = 'unconfigured';

/** What the record settles on its own: a half already confirmed, or one that never was. Null when Coder has to be asked. */
function settled(alreadyGone, ...anythingToEnd) {
  if (alreadyGone) return DONE;
  return anythingToEnd.some(Boolean) ? null : NONE;
}

/**
 * The key: deleted by its id, or found by its name first when the start never
 * learned the id. No key of that name means none was made, or it is already
 * deleted: the first try comes minutes after the start stopped waiting.
 */
async function endKey(fetchImpl, place, session) {
  const known = settled(session.keyGone, session.keyId, session.keyName);
  if (known) return known;
  if (!place) return { gone: false, word: UNCONFIGURED };
  const target = session.keyId ? { id: session.keyId } : await findVisitorKey(fetchImpl, place, session.keyName);
  if (target.missing) return { gone: true, word: 'not found', by: 'not found' };
  if (!target.id) return { gone: false, word: target.kind };
  const { kind } = await deleteKeyCall(fetchImpl, place, target.id);
  return ['ok', 'gone'].includes(kind) ? { gone: true, word: kind, by: kind, id: target.id } : { gone: false, word: kind, id: target.id };
}

/**
 * The workspace: read back first, and asked to be deleted unless a delete is
 * already under way. Only a read that finds it gone counts. Coder's answer to
 * the delete means a build was queued, and that build can fail; the next try
 * then sees a workspace with a failed delete, and asks again.
 */
async function endWorkspace(fetchImpl, place, session) {
  const known = settled(session.workspaceGone, session.workspaceId, session.workspaceName);
  if (known) return known;
  if (!place) return { gone: false, word: UNCONFIGURED };
  const read = await readVisitorWorkspace(fetchImpl, place, session);
  if (read.missing) return { gone: true, word: read.by, by: read.by };
  return read.id ? askForDelete(fetchImpl, place, read) : { gone: false, word: read.kind };
}

/** Ask Coder to delete a workspace that is still there, unless it is already doing that. */
async function askForDelete(fetchImpl, place, read) {
  if (read.deleting) return { gone: false, word: 'deleting', id: read.id };
  const { kind } = await deleteWorkspaceCall(fetchImpl, place, read.id);
  return { gone: false, word: kind === 'ok' ? 'delete asked for' : kind, id: read.id };
}
