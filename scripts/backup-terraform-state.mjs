#!/usr/bin/env node
/**
 * Copies the current Terraform state of each HCP Terraform workspace into the
 * private container `terraform-state` in Azure Storage.
 *
 * Terraform's state is its record of everything it manages, and it holds
 * secret values in plain text. So this script treats every byte as secret:
 *
 *   - the state is held in memory only and is never written to disk;
 *   - what is printed is fixed words, the workspace, the serial (a counter
 *     that goes up with each change), the lineage (the id Terraform gives a
 *     state when it is first made), the size, a SHA-256 and the copy's name;
 *   - no answer from either service, no download address and no error text
 *     from a library is ever printed, because each can carry part of the
 *     state or a link that opens it. JSON.parse, for one, quotes the text it
 *     could not read.
 *
 * It is a backup only. HCP Terraform stays the place Terraform reads and
 * writes its state; nothing here can change a state or start a run.
 *
 * WHAT IT DOES for each workspace:
 *
 *   1. reads the current state version (one saved copy of the state) and the
 *      address it can be downloaded from
 *      (https://developer.hashicorp.com/terraform/cloud-docs/api-docs/state-versions);
 *   2. downloads it, and checks that it is a Terraform state: format 4, a
 *      lineage, a serial equal to the one the API gave, and some resources;
 *   3. adds it to the container as a new blob (a stored file) under a name
 *      that has never been used;
 *   4. compares the MD5 (a checksum) Azure worked out from the bytes it
 *      stored with the one worked out here. The job's identity cannot read
 *      the container, so this is how the copy is verified: Put Blob returns
 *      the checksum, and refuses the upload when it does not match
 *      (https://learn.microsoft.com/rest/api/storageservices/put-blob).
 *
 * Both workspaces are always tried. Exit 0 when every copy was stored and
 * verified, 1 when any was not.
 *
 * Reads TFC_TOKEN from the environment. The Azure token comes from the
 * signed-in `az` program and goes straight into memory.
 */
import './lib/require-new-node.mjs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';

export const ORGANIZATION = 'hcw';
/** The two workspaces this repository uses: infra/ and infra-lab/. */
export const WORKSPACES = ['hcw-azure', 'hcw-lab'];
/** `lab_hybrid_backups` in infra/lab-hybrid-backups.tf, container in infra/state-backup.tf. */
export const CONTAINER_URL = 'https://stlabhybridprodcus01.blob.core.windows.net/terraform-state';

const API = 'https://app.terraform.io/api/v2';
/** The only hosts the HCP Terraform token is sent to, or a state is read from. */
const STATE_HOSTS = new Set(['app.terraform.io', 'archivist.terraform.io']);
const TIMEOUT_MS = 60_000;
const ATTEMPTS = 3;

/** An error whose message is written here, so it is safe to print. */
export class BackupError extends Error {
  constructor(message, { retry = false } = {}) {
    super(message);
    this.name = 'BackupError';
    this.retry = retry;
  }
}

/** One request that never leaks: a failure becomes fixed words. */
async function request(fetchImpl, what, url, options) {
  try {
    return await fetchImpl(url, { redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS), ...options });
  } catch {
    throw new BackupError(`${what}: no answer (network error or more than ${TIMEOUT_MS / 1000} seconds).`, { retry: true });
  }
}

/** Reads a whole answer into memory. */
async function bytesOf(response, what) {
  try {
    return Buffer.from(await response.arrayBuffer());
  } catch {
    throw new BackupError(`${what}: the answer stopped part-way.`, { retry: true });
  }
}

const isPassing = (status) => status === 429 || status >= 500;

/** Why HCP Terraform said no, in words that say what to do. */
function hcpRefusal(what, status) {
  const hint =
    {
      401: ' The token is wrong or has expired: replace the TFC_TOKEN secret.',
      403: ' The token may not read this: it needs the workspace permission "read state versions".',
      404: ' HCP Terraform says 404 when the thing does not exist and also when the token may not see it: it needs the workspace permission "read state versions".',
    }[status] ?? '';
  return new BackupError(`${what}: HCP Terraform answered ${status}.${hint}`, { retry: isPassing(status) });
}

async function hcpGet(fetchImpl, token, what, path) {
  const response = await request(fetchImpl, what, `${API}${path}`, {
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/vnd.api+json' },
  });
  if (response.status !== 200) throw hcpRefusal(what, response.status);
  try {
    return JSON.parse((await bytesOf(response, what)).toString('utf8')).data;
  } catch (error) {
    if (error instanceof BackupError) throw error;
    throw new BackupError(`${what}: the answer was not JSON.`);
  }
}

/** Downloads the state, following a redirect only to a host on the list. */
async function download(fetchImpl, token, address) {
  const what = 'Download the state';
  let next = address;
  for (let hop = 0; hop < 3; hop += 1) {
    const url = URL.canParse(next) ? new URL(next) : null;
    if (url?.protocol !== 'https:' || !STATE_HOSTS.has(url.host)) {
      throw new BackupError(`${what}: the address is not an https address of HCP Terraform, so nothing was sent to it.`);
    }
    const response = await request(fetchImpl, what, url.href, { headers: { Authorization: `Bearer ${token}` } });
    if (response.status === 200) return bytesOf(response, what);
    if (response.status < 300 || response.status > 399) throw hcpRefusal(what, response.status);
    const location = response.headers.get('location') ?? '';
    next = URL.canParse(location, url) ? new URL(location, url).href : '';
  }
  throw new BackupError(`${what}: redirected too many times.`);
}

const LINEAGE = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** What a state must be to count as a backup, in order: a test, and what is said when it fails. */
const STATE_CHECKS = [
  [(state) => state?.version === 4, 'The download is not a Terraform state of format 4.'],
  [(state) => Number.isSafeInteger(state.serial) && state.serial >= 0, 'The state has no usable serial.'],
  [(state) => LINEAGE.test(String(state.lineage)), 'The state has no usable lineage.'],
  [
    (state, expectedSerial) => state.serial === expectedSerial,
    'The state has another serial than the one HCP Terraform named, so it is not the current one.',
  ],
  [
    (state) => Array.isArray(state.resources) && state.resources.length > 0,
    'The state holds no resources. An empty state is not a backup of this estate.',
  ],
];

/**
 * Checks that the bytes are a whole Terraform state, and the one asked for.
 *
 * @param {Buffer} bytes the downloaded state
 * @param {number} expectedSerial the serial the API gave for this version
 * @returns {{serial: number, lineage: string}}
 */
export function readState(bytes, expectedSerial) {
  let state;
  try {
    state = JSON.parse(bytes.toString('utf8'));
  } catch {
    throw new BackupError('The download is not JSON, so it is not a Terraform state.');
  }
  const failed = STATE_CHECKS.find(([passes]) => !passes(state, expectedSerial));
  if (failed) throw new BackupError(failed[1]);
  return { serial: state.serial, lineage: state.lineage };
}

/** Adds the bytes as a new blob and checks the checksum Azure returns. */
async function upload(fetchImpl, storageToken, name, bytes) {
  const what = 'Store the copy';
  const md5 = createHash('md5').update(bytes).digest('base64');
  const response = await request(fetchImpl, what, `${CONTAINER_URL}/${name}`, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${storageToken}`,
      'x-ms-version': '2023-11-03',
      'x-ms-date': new Date().toUTCString(),
      'x-ms-blob-type': 'BlockBlob',
      'Content-Type': 'application/json',
      'Content-MD5': md5,
      // Create only: a name that exists is refused, never overwritten.
      'If-None-Match': '*',
    },
    body: bytes,
  });
  if (response.status !== 201) {
    const hint =
      {
        400: ' The bytes Azure received did not match their checksum, or the request was malformed.',
        403: ' The identity may not add a blob here. Is state_backup_writer_enabled true in hcw-azure, and has that run been applied?',
        404: ' The container terraform-state does not exist yet: apply infra/state-backup.tf.',
        409: ' A blob of this name already exists.',
      }[response.status] ?? '';
    throw new BackupError(`${what}: Azure Storage answered ${response.status}.${hint}`, { retry: isPassing(response.status) });
  }
  if (response.headers.get('content-md5') !== md5) {
    throw new BackupError(`${what}: Azure did not return the same checksum, so the copy is not verified.`);
  }
}

/**
 * Backs up one workspace once.
 *
 * @returns {Promise<{workspace: string, serial: number, lineage: string, size: number, sha256: string, name: string}>}
 */
export async function backupWorkspace({ workspace, token, storageToken, fetchImpl = fetch, now = () => new Date() }) {
  const found = await hcpGet(fetchImpl, token, 'Find the workspace', `/organizations/${ORGANIZATION}/workspaces/${workspace}`);
  if (!/^ws-[A-Za-z0-9]+$/.test(String(found?.id))) throw new BackupError('Find the workspace: the answer holds no workspace id.');

  const version = await hcpGet(fetchImpl, token, 'Read the current state version', `/workspaces/${found.id}/current-state-version`);
  const attributes = version?.attributes ?? {};
  // `pending` means the state is still being uploaded by a run.
  if (attributes.status && attributes.status !== 'finalized') {
    throw new BackupError('Read the current state version: it is not finished yet.', { retry: true });
  }
  if (!Number.isSafeInteger(attributes.serial)) throw new BackupError('Read the current state version: the answer holds no serial.');

  const bytes = await download(fetchImpl, token, String(attributes['hosted-state-download-url']));
  const { serial, lineage } = readState(bytes, attributes.serial);
  const name = `${workspace}/${now().toISOString().replace(/[:.]/g, '-')}-serial-${serial}.tfstate`;
  await upload(fetchImpl, storageToken, name, bytes);
  return { workspace, serial, lineage, size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'), name };
}

/** What may be said about an error: its own words if they were written here. */
export function sayError(error) {
  return error instanceof BackupError ? error.message : 'Stopped by an unexpected error. Its text is not shown, because it could quote the state.';
}

/**
 * Backs up one workspace and prints what happened.
 *
 * A failure that can pass by itself (no answer, a 429 or a 5xx) is tried
 * again. Each try has its own blob name, so a copy whose answer was lost is
 * left as an extra copy and is not in the way.
 *
 * @returns {Promise<boolean>} whether a verified copy was stored
 */
async function backupWithRetries({ log, wait, ...options }, attempt = 1) {
  const { workspace } = options;
  try {
    const copy = await backupWorkspace(options);
    log(`OK      ${workspace}: serial ${copy.serial}, lineage ${copy.lineage}, ${copy.size} bytes`);
    log(`        stored as ${copy.name}`);
    log(`        sha256 ${copy.sha256}; Azure's own checksum of the stored copy matches`);
    return true;
  } catch (error) {
    const again = error.retry === true && attempt < ATTEMPTS;
    log(`${again ? 'RETRY ' : 'FAILED'}  ${workspace}: ${sayError(error)}`);
    if (!again) return false;
  }
  await wait(attempt * 10_000);
  return backupWithRetries({ log, wait, ...options }, attempt + 1);
}

/**
 * Backs up every workspace, one after the other.
 *
 * @returns {Promise<number>} the exit code
 */
export async function run({ log = console.log, wait = sleep, workspaces = WORKSPACES, ...options }) {
  let failed = 0;
  for (const workspace of workspaces) {
    if (!(await backupWithRetries({ ...options, workspace, log, wait }))) failed += 1;
  }
  if (failed > 0) {
    log(`${failed} of ${workspaces.length} workspaces NOT backed up.`);
    return 1;
  }
  log(`All ${workspaces.length} copies stored and verified.`);
  return 0;
}

/** A short-lived Azure Storage token from the signed-in `az`, never printed. */
export function azureStorageToken(exec = execFileSync) {
  let token = '';
  try {
    token = exec('az', ['account', 'get-access-token', '--resource', 'https://storage.azure.com/', '--query', 'accessToken', '--output', 'tsv'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: TIMEOUT_MS,
    }).trim();
  } catch {
    // Said below. The error object can hold the program's output.
  }
  if (!token) throw new BackupError('The Azure sign-in gave no token for Azure Storage.');
  return token;
}

async function main() {
  const token = process.env.TFC_TOKEN;
  if (!token) throw new BackupError('TFC_TOKEN is not set.');
  return run({ token, storageToken: azureStorageToken() });
}

if (import.meta.main) {
  main()
    .then((code) => {
      process.exitCode = code;
    })
    .catch((error) => {
      console.log(`FAILED  ${sayError(error)}`);
      process.exitCode = 1;
    });
}
