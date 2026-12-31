/**
 * labs/visitor-coder.js — the calls the visitor sessions make to Coder
 * (visitor-session.js has the header that explains them): make a visitor's
 * workspace, read it back, and delete it, each under a timeout and with
 * nothing Coder wrote carried into an error. visitor-account.js checks the
 * account a workspace is made for, and visitor-key.js makes and deletes the
 * visitor's key.
 */
import {
  CODER_CALL_TIMEOUT_MS,
  CODER_FETCH_OPTIONS,
  CODER_PROVISION_TIMEOUT_MS,
  isCoderId,
  isLabWorkspaceName,
} from './visitor-model.js';
import { labParameter } from './visitor-lab-choice.js';

/**
 * A signal that aborts a Coder call after `config.timeoutMs` (default
 * CODER_CALL_TIMEOUT_MS for a delete, CODER_PROVISION_TIMEOUT_MS for the calls
 * that provision a session), so a Coder that hangs cannot hold a request open.
 * None of the Coder calls had one before (#1388).
 */
export const coderTimeout = (config, fallbackMs = CODER_CALL_TIMEOUT_MS) =>
  AbortSignal.timeout(config?.timeoutMs ?? fallbackMs);

/** The options of one call to Coder: the caller's, no redirect, and the timeout. */
export const coderInit = (config, init, fallbackMs = CODER_CALL_TIMEOUT_MS) => ({
  ...init,
  ...CODER_FETCH_OPTIONS,
  signal: coderTimeout(config, fallbackMs),
});

/**
 * The headers of a call: who is asking, and JSON both ways when there is a
 * body. The token goes in `Authorization` and not in Coder's own
 * `Coder-Session-Token`: these calls pass through Caddy on the lab host, which
 * writes a request's headers in some warnings and hides only the first of the
 * two. Coder takes either (coderd/httpmw/apikey.go at v2.40.4, `bearerToken`).
 */
export const coderHeaders = (config, hasBody = false) => ({
  ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
  Accept: 'application/json',
  Authorization: `Bearer ${config.token}`,
});

/**
 * The error a provisioning call throws when Coder refuses it: the step and the
 * HTTP status, and nothing Coder wrote in its answer (#1403, item 9). Coder's
 * text can name users, templates or its own settings, and this message reaches
 * a log line. `statusCode` lets `errorKind` report the status on its own.
 */
export function coderRefusal(what, status) {
  const shown = Number.isInteger(status) ? `HTTP ${status}` : 'a refusal';
  return Object.assign(new Error(`${what}: ${shown}`), Number.isInteger(status) ? { statusCode: status } : {});
}

/**
 * One call of a start, answered as JSON: a GET, or a POST when there is a
 * `body`. `what` is the sentence a refusal is thrown with (`coderRefusal`).
 */
export async function coderJson(fetchImpl, config, path, { what, body }) {
  const init =
    body === undefined
      ? { method: 'GET', headers: coderHeaders(config) }
      : { method: 'POST', headers: coderHeaders(config, true), body: JSON.stringify(body) };
  const res = await fetchImpl(`${config.base}${path}`, coderInit(config, init, CODER_PROVISION_TIMEOUT_MS));
  if (!res.ok) {
    await releaseBody(res);
    throw coderRefusal(what, res.status);
  }
  return res.json();
}

export async function getTemplateByName(fetchImpl, config, templateName = 'hcw-lab') {
  const templates = await coderJson(fetchImpl, config, '/api/v2/templates', { what: 'Failed to list Coder templates' });
  const matched = Array.isArray(templates) ? templates.find((t) => t.name === templateName) : null;
  if (!matched) {
    throw new Error(`Coder template '${templateName}' not found`);
  }
  return matched;
}

/** The one organization this Coder has. */
async function getOrganization(fetchImpl, config) {
  const orgs = await coderJson(fetchImpl, config, '/api/v2/organizations', { what: 'Failed to list Coder organizations' });
  const first = Array.isArray(orgs) ? orgs[0] : null;
  if (!first) throw new Error('No default Coder organization found');
  return first;
}

/** The address of a visitor's editor: the one address Caddy serves for the account (ADR 0065). */
export const editorUrl = (workspaceName, account) =>
  `https://code-server--${workspaceName}--${account}.coder.lab.hybridcloudworks.com/?folder=/tmp/home/lab`;

/**
 * Make the visitor's workspace, owned by the place's account. `config` is the
 * place's (`placeConfig`), and `userId` the account's id as Coder just gave
 * it (visitor-account.js). An answer that is not a workspace of that account is
 * a failure, because the visitor's key is limited to the id in it.
 */
export async function createVisitorWorkspace(
  fetchImpl,
  config,
  { userId, workspaceName, labId, templateName = 'hcw-lab' }
) {
  const chosenLab = labParameter(labId);
  const template = await getTemplateByName(fetchImpl, config, templateName);
  const organization = await getOrganization(fetchImpl, config);
  const workspace = await coderJson(
    fetchImpl,
    config,
    `/api/v2/organizations/${encodeURIComponent(organization.id)}/members/${encodeURIComponent(userId)}/workspaces`,
    {
      what: 'Failed to create visitor workspace',
      body: { template_id: template.id, name: workspaceName, autostart: true, ...chosenLab },
    }
  );
  if (!isPlacesWorkspace(workspace, config)) throw new Error('Coder answered with a workspace that is not the visitor account’s');
  return { workspace, accessUrl: editorUrl(workspaceName, config.account) };
}

/** Is this Coder's answer a workspace, by a real id, that the place's account owns? */
const isPlacesWorkspace = (workspace, config) => isCoderId(workspace?.id) && workspace.owner_name === config.account;

/*
 * What a stored id or name must look like before it is written into a Coder
 * URL path (`isCoderId`, `isLabWorkspaceName` above). These values come from
 * Coder's own answers, or from the broker's own choices, and are saved in the
 * session record, which no visitor writes; the unattended sweep still carries
 * a token that can delete, so it sends nothing that is not plainly what the
 * record says it is.
 */

/** Let go of an answer's body without reading it; a failure to is no failure of the call. */
export async function releaseBody(res) {
  try {
    await res.body?.cancel();
  } catch {
    // The status is already read.
  }
}

/** `timeout` or `network`: why a call to Coder gave no answer. */
export const noAnswerKind = (error) =>
  error?.name === 'TimeoutError' || error?.name === 'AbortError' ? 'timeout' : 'network';

/**
 * One call of a clean-up, with a timeout, whose status is all that matters.
 * `kind` says what happened in a few safe words for a log line: `ok`, `gone`
 * (404 or 410), `HTTP 409`, `timeout`, `network`. Never the response text and
 * never an id.
 */
export async function coderStatusCall(fetchImpl, config, url, init) {
  try {
    const res = await fetchImpl(url, coderInit(config, init));
    // Only the status matters; let go of the body so the connection is not held for it.
    await releaseBody(res);
    if (res.ok) return { kind: 'ok' };
    if (res.status === 404 || res.status === 410) return { kind: 'gone' };
    return { kind: Number.isInteger(res.status) ? `HTTP ${res.status}` : 'refused' };
  } catch (error) {
    return { kind: noAnswerKind(error) };
  }
}

/**
 * Read one thing of a clean-up back. `what` is the word its answers start
 * with (`lookup`). It answers one of:
 *  - `{ found }`: what Coder answered with, for the caller to check.
 *  - `{ missing: true, status }`: Coder has no such thing (404), or has
 *    deleted it (410).
 *  - `{ kind }`: Coder did not say (`lookup HTTP 500`, `lookup timeout`,
 *    `lookup network`). Never an id or any of Coder's text.
 */
export async function coderRead(fetchImpl, config, path, what) {
  try {
    const res = await fetchImpl(`${config.base}${path}`, coderInit(config, { method: 'GET', headers: coderHeaders(config) }));
    if (res.ok) return { found: await res.json() };
    await releaseBody(res);
    if (res.status === 404 || res.status === 410) return { missing: true, status: res.status };
    return { kind: Number.isInteger(res.status) ? `${what} HTTP ${res.status}` : `${what} refused` };
  } catch (error) {
    return { kind: `${what} ${noAnswerKind(error)}` };
  }
}

/** Where a session's workspace is read: by its id, or by its name when Coder never gave one. Null when neither may be sent. */
function workspacePath({ workspaceId, workspaceName }) {
  if (workspaceId !== undefined) return isCoderId(workspaceId) ? `/api/v2/workspaces/${encodeURIComponent(workspaceId)}` : null;
  return isLabWorkspaceName(workspaceName) ? `/api/v2/users/me/workspace/${encodeURIComponent(workspaceName)}` : null;
}

/** Is the workspace on its way out: a delete that is queued or running? One that failed or was stopped is not. */
const isBeingDeleted = (workspace) =>
  workspace.latest_build?.transition === 'delete' && ['pending', 'deleting'].includes(workspace.latest_build.status);

/**
 * Read a session's workspace back: by its id, or, for a start whose workspace
 * call gave no answer (it timed out, say) after Coder may have gone on and
 * made it, by its name among the account's own. Coder's API: `GET
 * /api/v2/workspaces/{workspace}` answers 410 for one that was deleted
 * (coderd/workspaces.go at v2.40.4, `workspace`), and `GET
 * /api/v2/users/{user}/workspace/{workspacename}` 404 when there is none.
 *
 * It answers one of:
 *  - `{ id, deleting }`: the workspace, and only when it is this record's own:
 *    the id or the name is the one asked for, and its owner is the place's
 *    account. Anything else is `lookup mismatch` and is never deleted.
 *  - `{ missing: true, by }`: it is gone; `by` is what confirmed it
 *    (`deleted` for a 410, `not found` for a name). A 404 for an id is not
 *    that: this Coder made that workspace and answers 410 once it is deleted,
 *    so a 404 means the token may not see it, and it may still be running.
 *  - `{ kind }`: Coder did not say, or the record's id or name may not be sent.
 */
export async function readVisitorWorkspace(fetchImpl, config, session) {
  const path = workspacePath(session);
  if (!path) return { kind: session.workspaceId === undefined ? 'lookup invalid name' : 'invalid id' };
  const read = await coderRead(fetchImpl, config, path, 'lookup');
  if (read.missing) return missingWorkspace(session, read.status);
  if (!read.found) return { kind: read.kind };
  const workspace = read.found;
  const asked = session.workspaceId === undefined ? workspace.name === session.workspaceName : workspace.id === session.workspaceId;
  if (!asked || !isPlacesWorkspace(workspace, config)) return { kind: 'lookup mismatch' };
  return { id: workspace.id, deleting: isBeingDeleted(workspace) };
}

function missingWorkspace(session, status) {
  if (session.workspaceId === undefined) return { missing: true, by: 'not found' };
  return status === 410 ? { missing: true, by: 'deleted' } : { kind: `lookup HTTP ${status}` };
}

/** Ask Coder to delete a workspace. `ok` means a delete build was queued, not that the workspace is gone. */
export const deleteWorkspaceCall = (fetchImpl, config, workspaceId) =>
  coderStatusCall(fetchImpl, config, `${config.base}/api/v2/workspaces/${encodeURIComponent(workspaceId)}/builds`, {
    method: 'POST',
    headers: coderHeaders(config, true),
    body: JSON.stringify({ transition: 'delete' }),
  });
