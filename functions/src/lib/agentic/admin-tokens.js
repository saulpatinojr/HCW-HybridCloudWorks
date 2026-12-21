/**
 * agentic/admin-tokens.js — making, replacing and revoking a worker token
 * (ADR 0052, section 5), super_admin only:
 *
 *   POST   cms/agentic/workers/{workerId}/token   make or replace (shown once)
 *   DELETE cms/agentic/workers/{workerId}/token   revoke, and put back the worker's job
 *
 * A token's value is in one answer only, the one that made it, and is never
 * logged, stored or audited: the site keeps its SHA-256.
 */
import { randomUUID } from 'node:crypto';
import { ADMIN_CONFIG_PARTITION } from '../cosmos-client.js';
import { recordMutationAudit } from '../audit.js';
import { AGENTIC_JOBS_CONTAINER, unclaimJob } from './jobs.js';
import { note, updateJob } from './service.js';
import {
  TOKEN_RECORD_KIND,
  TOKEN_RECORD_PREFIX,
  buildTokenRecord,
  generateWorkerToken,
  isWorkerId,
  presentTokenRecord,
} from './tokens.js';
import { actorId, adminRoute, json, refuse } from './admin-common.js';

/**
 * Every token record of one worker. Filtered on `kind` as well as the id
 * prefix, so a document that only happens to share the prefix is never
 * counted, replaced or revoked as a token.
 */
const tokenRecordsOf = (store, workerId) =>
  store.queryDocs(
    'admin_config',
    'SELECT * FROM c WHERE STARTSWITH(c.id, @prefix) AND c.kind = @kind AND c.workerId = @workerId',
    [
      { name: '@prefix', value: TOKEN_RECORD_PREFIX },
      { name: '@kind', value: TOKEN_RECORD_KIND },
      { name: '@workerId', value: workerId },
    ]
  );

/** Put back any job the worker holds, with no attempt and no release counted. */
async function releaseWorkerJobs(deps, workerId) {
  const held = await deps.store.queryDocs(
    AGENTIC_JOBS_CONTAINER,
    "SELECT * FROM c WHERE c.status = 'claimed' AND c.claim.workerId = @workerId",
    [{ name: '@workerId', value: workerId }]
  );
  let released = 0;
  for (const job of held) {
    const written = await updateJob(deps, job, (current) =>
      current.status === 'claimed' && current.claim?.workerId === workerId ? unclaimJob(current) : null
    );
    if (written) released += 1;
  }
  return released;
}

/** The worker named by the route, or the refusal. */
function routeWorker(request) {
  const workerId = String(request.params?.workerId || '');
  return isWorkerId(workerId)
    ? { workerId }
    : {
        error: refuse(400, 'invalid-worker', 'A worker name is lower-case letters, digits and dashes, up to 40, and does not start with "token-".'),
      };
}

/**
 * Delete the worker's other token records made no later than `record`, one
 * by one. A delete that fails is logged as one fixed line and left for the
 * next Replace or Revoke: the new token has already been made and must still
 * be shown. A record made after this one (a second press a moment later) is
 * left alone, so the later press's new token is never deleted by the earlier
 * one. Resolves how many older records there were, and whether all went.
 */
async function deleteOlderTokens(deps, workerId, record) {
  const older = (await tokenRecordsOf(deps.store, workerId)).filter(
    (row) => row.id !== record.id && String(row.createdAt || '') <= record.createdAt
  );
  let allDeleted = true;
  for (const row of older) {
    try {
      await deps.store.deleteDoc('admin_config', row.id, ADMIN_CONFIG_PARTITION);
    } catch {
      allDeleted = false;
      note(deps.log, 'token', 'old-token-not-deleted');
    }
  }
  return { replaced: older.length, allDeleted };
}

/** POST cms/agentic/workers/{workerId}/token: make, or replace. Shown once. */
export const makeToken = (deps, request, context) =>
  adminRoute(deps, request, context, {
    role: 'super_admin',
    failedLine: 'agentic token: failed',
    failedMessage: 'The token could not be made.',
    run: async (auth) => {
      const worker = routeWorker(request);
      if (worker.error) return worker.error;
      const { workerId } = worker;
      const token = generateWorkerToken();
      const record = buildTokenRecord({ token, workerId, actor: actorId(auth.user), now: deps.now });
      // The new record exists before any old one is deleted, so the worker is
      // never left with no token; once it exists, nothing below may lose it.
      await deps.store.createDoc('admin_config', record);
      const { replaced, allDeleted } = await deleteOlderTokens(deps, workerId, record);
      await recordMutationAudit(deps.store, {
        action: replaced ? 'agentic_worker_token_replaced' : 'agentic_worker_token_made',
        actor: auth.user,
        resource: `agentic-worker:${workerId}`,
        before: null,
        after: presentTokenRecord(record),
        now: deps.now,
        uuid: randomUUID,
        context,
      }).catch(() => note(deps.log, 'token', 'audit-not-written'));
      return json(200, {
        token,
        workerId,
        createdAt: record.createdAt,
        expiresAt: record.expiresAt,
        replaced: replaced > 0,
        oldTokenStopped: allDeleted,
        message: allDeleted
          ? 'This is the only time the token is shown. Store it on the worker computer now.'
          : 'This is the only time the token is shown. Store it on the worker computer now. The old token could not be removed yet: press Replace again, or Revoke and then Make, to stop it.',
      });
    },
  });

/** DELETE cms/agentic/workers/{workerId}/token: revoke, and put back the worker's job. */
export const revokeToken = (deps, request, context) =>
  adminRoute(deps, request, context, {
    role: 'super_admin',
    failedLine: 'agentic revoke: failed',
    failedMessage: 'The token could not be revoked.',
    run: async (auth) => {
      const worker = routeWorker(request);
      if (worker.error) return worker.error;
      const { workerId } = worker;
      const records = await tokenRecordsOf(deps.store, workerId);
      for (const row of records) await deps.store.deleteDoc('admin_config', row.id, ADMIN_CONFIG_PARTITION);
      const releasedJobs = await releaseWorkerJobs(deps, workerId);
      if (records.length) {
        await recordMutationAudit(deps.store, {
          action: 'agentic_worker_token_revoked',
          actor: auth.user,
          resource: `agentic-worker:${workerId}`,
          before: records.map(presentTokenRecord),
          after: null,
          now: deps.now,
          uuid: randomUUID,
          context,
        });
      }
      return json(200, { revoked: records.length, releasedJobs });
    },
  });
