/**
 * A GitHub Actions secret's row in the credential register names every
 * workflow that reads it.
 *
 * The row for MANIFEST_APP_PRIVATE_KEY (the private key of this repository's
 * GitHub App) said four workflows while seven read the key (#1778, #1795). A
 * workflow that starts reading the key, or stops, fails here until the row in
 * functions/src/lib/credentials/register.js and the two standards pages
 * (docs/standards/required-inputs.md, variables-and-secrets.md) say so.
 *
 * The row for CLOUDFLARE_AUDIT_LOG_TOKEN (the read-only Cloudflare token the
 * daily DNS audit uses) is held the same way, and to one more thing: every job
 * that reads the secret runs in the `automation` environment, which is where
 * the row, the Cloudflare card and the one line that replaces the token all
 * say it is stored. A job that read it from anywhere else would be reading a
 * different copy, which the reminder knows nothing about.
 *
 * It lives in scripts/, not beside the register, because this row of the CI
 * matrix already runs on every workflow change and the functions row does not.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, it, expect } from 'vitest';
import { parse } from 'yaml';

import { findCredential } from '../functions/src/lib/credentials/register.js';

const workflowsDir = fileURLToPath(new URL('../.github/workflows/', import.meta.url));

describe('the credential register and the workflows agree on who reads the GitHub App key', () => {
  const readers = readdirSync(workflowsDir)
    .filter((file) => /\.ya?ml$/.test(file))
    .filter((file) => readFileSync(workflowsDir + file, 'utf8').includes('secrets.MANIFEST_APP_PRIVATE_KEY'))
    .sort();

  it('MANIFEST_APP_PRIVATE_KEY lists exactly the workflows that use it', () => {
    const row = findCredential('gh-manifest-app-private-key');
    const listed = row.consumer.split(', ').sort();

    expect(readers.length).toBeGreaterThan(0);
    expect(listed).toEqual(readers);
  });
});

describe('the credential register and the workflows agree on who reads the Cloudflare audit-log token', () => {
  const SECRET = 'secrets.CLOUDFLARE_AUDIT_LOG_TOKEN';
  const workflows = readdirSync(workflowsDir)
    .filter((file) => /\.ya?ml$/.test(file))
    .map((file) => ({ file, text: readFileSync(workflowsDir + file, 'utf8') }))
    .filter(({ text }) => text.includes(SECRET));
  const row = findCredential('gh-cloudflare-audit-log-token');

  it('CLOUDFLARE_AUDIT_LOG_TOKEN names every workflow that uses it, and today that is the daily check alone', () => {
    expect(workflows.map(({ file }) => file)).toEqual(['checks-daily.yml']);
    for (const { file } of workflows) expect(row.consumer).toContain(file);
  });

  it('every job that reads it runs in the automation environment, where the row says it is stored', () => {
    const readingJobs = workflows.flatMap(({ file, text }) =>
      Object.entries(parse(text).jobs)
        .filter(([, job]) => JSON.stringify(job).includes(SECRET))
        .map(([id, job]) => ({ file, id, environment: job.environment?.name ?? job.environment })),
    );

    expect(readingJobs.length).toBeGreaterThan(0);
    for (const job of readingJobs) expect(job.environment, `${job.file} ${job.id}`).toBe('automation');
    expect(row.consumer).toContain('automation environment');
    expect(row.rotate).toContain('--env automation');
  });
});
