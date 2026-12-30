/**
 * session-catalog/based-on.js — the link from a session to the earlier one
 * it is based on (#2451). It reads other entries only through the function
 * it is handed, and logs nothing. What a profile is: ./profile.js.
 */
import { AuthoredError } from '../http/error-response.js';
import { PROFILE_LIMITS } from './lists.js';

const fail = (message) => {
  throw new AuthoredError(message);
};

/**
 * The Based on link to store. A link to the same entry as before is kept as
 * it was, even when that entry has since been deleted (its kept title is the
 * history the sheet shows). A new link must name an entry that exists, takes
 * its title as it is now, and must not lead back to this entry: the chain is
 * followed at most PROFILE_LIMITS.basedOnSteps steps.
 *
 * @param {object} args
 * @param {string|null} args.basedOnId
 * @param {object|null} args.current the stored Based on link, if any
 * @param {string} args.selfId
 * @param {(id: string) => Promise<object|null>} args.readEntry an entry by id, or null
 * @param {string} args.nowIso
 */
export async function resolveBasedOn({ basedOnId, current, selfId, readEntry, nowIso }) {
  if (!basedOnId) return null;
  const kept = current && current.catalogId === basedOnId ? current : null;
  const earlier = await readEntry(basedOnId);
  if (!earlier && !kept) fail('Based on must name an entry that is in the catalog.');
  let next = earlier;
  for (let step = 0; next; step += 1) {
    if (step >= PROFILE_LIMITS.basedOnSteps) {
      fail(`The Based on chain is longer than ${PROFILE_LIMITS.basedOnSteps} steps; check it does not go round in a circle.`);
    }
    const nextId = next.profile?.basedOn?.catalogId;
    if (!nextId) break;
    if (nextId === selfId) fail('Based on would go round in a circle back to this session.');
    next = await readEntry(nextId);
  }
  if (kept) return kept;
  return { catalogId: basedOnId, titleWhenLinked: String(earlier.title ?? ''), linkedAt: nowIso };
}
