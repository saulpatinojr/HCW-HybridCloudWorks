/**
 * The worker's numbers and names must match the site's (functions/src/lib/agentic/).
 *
 * The site's files are read as text, not imported, because they import the site's
 * database client, which this package does not install. Each value is found by its
 * `export const NAME = ...` line; a line that cannot be found fails the test, so a
 * renamed constant is noticed rather than skipped.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as worker from './constants.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const JOBS = readFileSync(join(HERE, '..', '..', 'functions', 'src', 'lib', 'agentic', 'jobs.js'), 'utf8');
const TOKENS = readFileSync(join(HERE, '..', '..', 'functions', 'src', 'lib', 'agentic', 'tokens.js'), 'utf8');
const COMMON = readFileSync(join(HERE, '..', '..', 'functions', 'src', 'lib', 'agentic', 'worker-common.js'), 'utf8');
const RESULT = readFileSync(join(HERE, '..', '..', 'functions', 'src', 'lib', 'agentic', 'worker-result.js'), 'utf8');

/** The text after `export const NAME =`, up to the end of that statement. */
function site(text, name) {
  const match = text.match(new RegExp(`export const ${name} = ([\\s\\S]*?);\\n`));
  assert.ok(match, `the site no longer exports ${name}`);
  return match[1].trim();
}

/** A module-level `const NAME = /.../;` (not exported) as a RegExp. */
function siteRegex(text, name) {
  const match = text.match(new RegExp(`^const ${name} = (/.+/[a-z]*);$`, 'm'));
  assert.ok(match, `the site no longer has const ${name}`);
  const [, body, flags] = match[1].match(/^\/(.+)\/([a-z]*)$/);
  return new RegExp(body, flags);
}

const number = (source) => Number(source.replace(/_/g, ''));
const list = (source) => [...source.matchAll(/'([^']+)'/g)].map((m) => m[1]);

test('the numbers match the site', () => {
  assert.equal(worker.HEARTBEAT_EVERY_MS, number(site(JOBS, 'HEARTBEAT_EVERY_MS')));
  assert.equal(worker.MAX_CLAIMED_MS, number(site(JOBS, 'MAX_CLAIMED_MS')));
  assert.equal(worker.MAX_RESULT_BYTES, number(site(JOBS, 'MAX_RESULT_BYTES')));
  assert.deepEqual(worker.CONTRACT_VERSIONS, [number(site(JOBS, 'CONTRACT_VERSION'))]);
});

test('the patterns and lists match the site', () => {
  assert.equal(String(worker.REPORTED_NAME_PATTERN), site(JOBS, 'REPORTED_NAME_PATTERN'));
  assert.deepEqual([...worker.WORKER_ERROR_CODES], list(site(JOBS, 'WORKER_ERROR_CODES')));
  assert.deepEqual([...worker.RELEASE_REASONS], list(site(JOBS, 'RELEASE_REASONS')));
  assert.match(JOBS, new RegExp(worker.JOB_ID_PATTERN.source.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&')), 'the job id pattern');
});

test('the token shape matches the site', () => {
  assert.equal(site(TOKENS, 'TOKEN_PREFIX'), "'hcwaw_'");
  assert.equal(number(site(TOKENS, 'TOKEN_RANDOM_CHARS')), 43);
  assert.match(`hcwaw_${'a'.repeat(43)}`, worker.WORKER_TOKEN_PATTERN);
});

test('the lease id and result id shapes match the site', () => {
  const leaseId = siteRegex(COMMON, 'LEASE_ID');
  assert.equal(String(worker.LEASE_ID_PATTERN), String(leaseId));
  // The worker makes each resultId with randomUUID; the site must accept that shape.
  const resultId = siteRegex(RESULT, 'RESULT_ID');
  for (let i = 0; i < 20; i += 1) assert.match(randomUUID(), resultId);
});
