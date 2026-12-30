/**
 * link-check.js — `checkLiveLinks`, weekly link-rot check for live pages.
 *
 * Ported from Site-Main index.js (088f458). Lives here rather than on the
 * VPS labs platform because the lab sandbox has no network access. Rot means
 * gone (404/410) or a hard network failure; 5xx and 429 are not alerted on a
 * weekly cadence. Every HEAD failure is confirmed with a GET — some CDNs
 * answer HEAD with 404 while serving the same URL over GET.
 *
 * A stored source address is whatever an editor or an import put there, so
 * each probe goes through the same guard as every other fetch of an address
 * this code did not choose (http/guarded-fetch.js): an address inside the
 * network, or a redirect to one, is not requested. Such a link is listed with
 * the broken ones, marked `refused`, so someone looks at it. A name that does
 * not resolve is an ordinary dead link (no answer), not a refused one.
 *
 * One alert at a time (owner-approved 2026-12-24): a check that read every live
 * piece closes the link alerts of earlier weeks. Links that are still gone are
 * in that day's own alert, so an old one says nothing new. Until then, alerts
 * of July and August were still open in December, their pages long back.
 */
import { digestDateOf, mergeDigest, raiseAlert } from './workflow-records.js';
import { ADDRESS_SELECT, pieceAddress } from '../cms/piece-address.js';
import { isPreconditionFailed } from '../cosmos-precondition.js';
import { buildWorkflowAlertUpdates } from '../ops-health.js';
import { getWorkflowAlertStatus } from '../ops-health-summaries.js';
import { pinnedDispatcher } from '../http/guarded-fetch.js';
import { armDeadline, releaseHop, requestWithRedirects } from '../http/fetch-hops.js';

const ALERT_TYPE = 'link_rot_detected';
const ALERT_SOURCE = 'checkLiveLinks';
/** The most live pieces one check reads; at the bound some may not have been read. */
export const LIVE_PIECES_BOUND = 300;

const CONCURRENCY = 8;
const PROBE_TIMEOUT_MS = 10000;
/** How many redirects one probe follows; each is checked by the guard before it is requested. */
const PROBE_MAX_REDIRECTS = 10;
const PROBE_HEADERS = { 'User-Agent': 'Mozilla/5.0 HybridCloudWorks-LinkCheck/1.0' };
/** What a probe answers for an address the guard will not request. */
export const REFUSED = 'refused';

/**
 * What one live piece asks the check to probe: its page, at the address the
 * one rule gives (cms/piece-address.js, #1991), and its source. Until #1991
 * the page's address was worked out here with no `blogUrl` and no
 * provider-and-slug step, so a piece reachable only that way was never
 * checked, and a path stored in `slugPageUrl` was probed as a relative
 * address and reported dead.
 */
export function collectLiveLinkTargets(data, docId) {
  const targets = [];
  const publicUrl = pieceAddress(data);
  if (publicUrl) targets.push({ docId, kind: 'page', url: publicUrl });
  const sourceUrl = String(data.sourceUrl || data.url || '').trim();
  if (/^https?:\/\//i.test(sourceUrl)) targets.push({ docId, kind: 'source', url: sourceUrl });
  return targets;
}

/**
 * One guarded request, answered with its HTTP status. The body is never
 * read: the status is all a probe needs, and the connection is given up as
 * soon as it is known.
 */
async function guardedStatus(url, method, { fetchImpl, resolve, dispatcherFor }) {
  const { signal, timer } = armDeadline(PROBE_TIMEOUT_MS);
  try {
    const { response, dispatcher } = await requestWithRedirects(url, {
      fetchImpl,
      resolve,
      dispatcherFor,
      maxRedirects: PROBE_MAX_REDIRECTS,
      httpsOnly: false,
      headers: PROBE_HEADERS,
      method,
      signal,
    });
    releaseHop(response, dispatcher);
    return response.status;
  } catch (error) {
    return statusOfBareRedirect(error);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * A redirect that names no place to go still answered: its own status is the
 * answer, as it was when the redirect was followed by plain fetch. Any other
 * failure is thrown on.
 */
function statusOfBareRedirect(error) {
  if (error?.code === 'REDIRECT_NO_LOCATION' && Number.isInteger(error.status)) return error.status;
  throw error;
}

/** True when the guard would not request the address (a name that does not resolve is not that). */
const addressRefused = (error) => error?.refused === true && error.unresolved !== true;

/** A probe's answer for a failed request: REFUSED when the guard said no, otherwise 0. */
const failedProbe = (error) => (addressRefused(error) ? REFUSED : 0);

/**
 * HTTP status of `url`; 0 on network failure, timeout or a name that does
 * not resolve; REFUSED when the guard will not request the address (or a
 * redirect led to one).
 *
 * @param {string} url
 * @param {typeof fetch} [fetchImpl]
 * @param {{ resolve?: Function, dispatcherFor?: Function }} [guard] - test seams of the guard
 */
export async function probeUrl(url, fetchImpl = globalThis.fetch, { resolve, dispatcherFor = pinnedDispatcher } = {}) {
  const deps = { fetchImpl, resolve, dispatcherFor };
  try {
    const status = await guardedStatus(url, 'HEAD', deps);
    if (status >= 400) return await guardedStatus(url, 'GET', deps);
    return status;
  } catch (error) {
    // A refusal is about the address, so asking again with GET would end the same way.
    if (error?.refused === true) return failedProbe(error);
    return guardedStatus(url, 'GET', deps).catch(failedProbe);
  }
}

/** Resolve one alert, unless someone changed or deleted it since it was read. */
async function resolveReplaced(store, alert, { nowIso, digestDate }) {
  const updates = buildWorkflowAlertUpdates({
    action: 'resolve',
    nowIso,
    actor: ALERT_SOURCE,
    normalizedResolutionNote: `Replaced by the link check of ${digestDate}.`,
    alertData: alert,
  });
  try {
    await store.replaceDocIfMatch(
      'workflow_alerts',
      { ...alert, ...updates },
      { partitionKey: alert.id }
    );
    return true;
  } catch (error) {
    // Their change stands, and the next check looks at the alert again.
    if (isPreconditionFailed(error) || error?.code === 404) return false;
    throw error;
  }
}

/**
 * Resolve the link alerts of earlier checks, all but `keepId`, writing the
 * fields the Resolve button writes. Answers how many it closed.
 */
async function closeEarlierAlerts(store, keepId, stamp) {
  const alerts = await store.queryDocs(
    'workflow_alerts',
    "SELECT * FROM c WHERE c.alertType = @type AND c.id != @keep AND (NOT IS_DEFINED(c.status) OR IS_NULL(c.status) OR c.status != 'resolved')",
    [
      { name: '@type', value: ALERT_TYPE },
      { name: '@keep', value: keepId },
    ]
  );
  const open = (alerts || []).filter((alert) => getWorkflowAlertStatus(alert) !== 'resolved');
  let closed = 0;
  for (const alert of open) {
    if (await resolveReplaced(store, alert, stamp)) closed += 1;
  }
  return closed;
}

/** One target as a row of the alert when its probe says it is broken, or null. */
function brokenRow(target, status) {
  if (status === REFUSED) return { ...target, status: 0, refused: true };
  return status === 404 || status === 410 || status === 0 ? { ...target, status } : null;
}

/**
 * The targets that are gone (404, 410), did not answer (0) or were not
 * requested because the guard refused the address (0, `refused: true`).
 */
async function findBroken(targets, fetchImpl, guard) {
  const broken = [];
  for (let i = 0; i < targets.length; i += CONCURRENCY) {
    const batch = targets.slice(i, i + CONCURRENCY);
    const statuses = await Promise.all(batch.map((t) => probeUrl(t.url, fetchImpl, guard)));
    broken.push(...statuses.map((status, idx) => brokenRow(batch[idx], status)).filter(Boolean));
  }
  return broken;
}

export function createLinkCheck({
  store,
  fetch: fetchImpl = globalThis.fetch,
  now = () => new Date(),
  log = {},
  // Test seams of the address guard; production resolves names and pins connections itself.
  resolve,
  dispatcherFor,
}) {
  async function run() {
    const rows = await store.queryDocs(
      'content',
      `SELECT TOP ${LIVE_PIECES_BOUND} c.id, ${ADDRESS_SELECT}, c.sourceUrl, c.url FROM c WHERE c.Live = true`,
      []
    );
    const targets = (rows || []).flatMap((data) => collectLiveLinkTargets(data, data.id));

    const broken = await findBroken(targets, fetchImpl, { resolve, dispatcherFor });
    const digestDate = digestDateOf(now());
    await mergeDigest(store, digestDate, {
      linkRot: {
        lastRunAt: now().toISOString(),
        checked: targets.length,
        broken: broken.length,
        sampleBroken: broken.slice(0, 15),
      },
    });
    const todaysAlertId = `link-rot-${digestDate}`;
    if (broken.length > 0) {
      await raiseAlert(
        store,
        todaysAlertId,
        {
          alertType: ALERT_TYPE,
          severity: 'warning',
          brokenCount: broken.length,
          checkedCount: targets.length,
          sampleBroken: broken.slice(0, 10),
          source: ALERT_SOURCE,
        },
        now
      );
      log.warn?.(`[checkLiveLinks] ${broken.length}/${targets.length} broken links detected`);
    } else {
      log.log?.(`[checkLiveLinks] All ${targets.length} links healthy`);
    }
    // After the day's own alert is written, so a failure in between leaves one
    // alert too many and never one too few. Nothing is closed by a check that
    // read no address, or that may not have read every piece.
    if (targets.length > 0 && rows.length < LIVE_PIECES_BOUND) {
      // A clean second run on one day closes that day's own alert as well.
      const closed = await closeEarlierAlerts(store, broken.length > 0 ? todaysAlertId : '', {
        nowIso: now().toISOString(),
        digestDate,
      });
      if (closed > 0) log.log?.(`[checkLiveLinks] Closed ${closed} earlier link alerts`);
    } else {
      log.warn?.(
        `[checkLiveLinks] Earlier link alerts left open: ${targets.length} addresses from ${(rows || []).length} live pieces (reads at most ${LIVE_PIECES_BOUND})`
      );
    }
    return { checked: targets.length, broken: broken.length };
  }
  return { run };
}
