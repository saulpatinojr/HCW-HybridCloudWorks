import { describe, it, expect, vi } from 'vitest';
import { createHash, webcrypto } from 'node:crypto';

// jsdom may lack crypto.subtle; the admin site (https) has it.
if (!globalThis.crypto?.subtle) vi.stubGlobal('crypto', webcrypto);
import {
  claimsLine,
  contentHashOf,
  findingsLine,
  formatCost,
  jobErrorOf,
  reviewStateOf,
  CLAUDE_BILLING_URL,
  isOutOfCredit,
} from './deepReviewModel';

const NOW = Date.parse('2026-12-20T12:00:00Z');

describe('deepReviewModel', () => {
  it('knows a used-up credit by the whole billing address, not by part of another one', () => {
    expect(isOutOfCredit(`No credit left. Add some at ${CLAUDE_BILLING_URL}.`)).toBe(true);
    expect(isOutOfCredit(`No credit left (${CLAUDE_BILLING_URL}), then try again.`)).toBe(true);
    expect(isOutOfCredit('Payment needed [HTTP_402]')).toBe(true);
    expect(isOutOfCredit(`Not read: https://example.com/?to=${CLAUDE_BILLING_URL}`)).toBe(false);
    expect(isOutOfCredit(`Not read: ${CLAUDE_BILLING_URL}.example.com/page`)).toBe(false);
    expect(isOutOfCredit(null)).toBe(false);
  });

  it('reads the stored review as none, running, complete or failed', () => {
    expect(reviewStateOf(null, NOW)).toBe('none');
    expect(reviewStateOf({ status: 'running', startedAt: '2026-12-20T11:55:00Z' }, NOW)).toBe(
      'running'
    );
    // The server's rule: a run older than 20 minutes died without writing its end.
    expect(reviewStateOf({ status: 'running', startedAt: '2026-12-20T11:00:00Z' }, NOW)).toBe(
      'failed'
    );
    expect(reviewStateOf({ status: 'running', startedAt: '2027-12-20T11:00:00Z' }, NOW)).toBe(
      'failed'
    );
    expect(reviewStateOf({ status: 'running' }, NOW)).toBe('failed');
    expect(reviewStateOf({ status: 'failed' }, NOW)).toBe('failed');
    expect(reviewStateOf({ status: 'complete', verdict: 'SIGN_OFF' }, NOW)).toBe('complete');
    expect(reviewStateOf({ status: 'complete', verdict: 'pass' }, NOW)).toBe('failed');
  });

  it('hashes the text exactly as the server does (functions content/deep-review/model.js)', async () => {
    const text = { title: ' Title ', subtitle: 'Sub', body: '## A\n\nBody.' };
    const server = createHash('sha256')
      .update('Title\nSub\n## A\n\nBody.')
      .digest('hex')
      .slice(0, 16);
    expect(await contentHashOf(text)).toBe(server);
  });

  it('says nothing about staleness where the browser cannot hash', async () => {
    vi.stubGlobal('crypto', {});
    expect(await contentHashOf({ title: 'x' })).toBeNull();
    vi.unstubAllGlobals();
  });

  it('says the counts in words', () => {
    expect(claimsLine({ claims: 43, verified: 37, incorrect: 4, unverified: 1, opinion: 1 })).toBe(
      '43 claims: 37 verified, 4 incorrect, 1 unverified, 1 opinion'
    );
    expect(claimsLine({ claims: 1, verified: 1 })).toBe('1 claim: 1 verified');
    expect(claimsLine({})).toBe('0 claims');
    expect(findingsLine({ blocking: 2 }, [{}, {}, {}])).toBe('3 findings, 2 blocking');
    expect(findingsLine({}, [{}])).toBe('1 finding');
  });

  it('formats cost and a failed job', () => {
    expect(formatCost(0.4821)).toBe('$0.48');
    expect(formatCost(0.004)).toBe('$0.0040');
    expect(jobErrorOf({ status: 'succeeded' })).toBeNull();
    expect(jobErrorOf({ status: 'failed', error: 'No draft.' })).toBe('No draft.');
    expect(jobErrorOf({ status: 'timeout' })).toMatch(/timeout/);
  });
});
