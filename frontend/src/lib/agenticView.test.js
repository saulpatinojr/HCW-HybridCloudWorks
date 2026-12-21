/**
 * The Agentic AI card's pure rules (ADR 0052): the light from the worker's
 * last check-in, the words for each job state, which jobs can be cancelled or
 * queued again, the engine as the server read it, and the two error tests
 * that tell an older server from a real refusal.
 */
import { describe, expect, it } from 'vitest';
import {
  AGENTIC_LABEL,
  agenticLight,
  canCancelJob,
  canRequeueJob,
  engineChipLabel,
  engineOf,
  isWorkerName,
  jobForContent,
  jobState,
  tokenRows,
} from './agenticView';
import { isAlreadyQueued, isServerTooOld } from './agenticApi';

const NOW = Date.parse('2026-12-21T12:00:00Z');
const ago = (minutes) => new Date(NOW - minutes * 60_000).toISOString();

describe('agenticLight', () => {
  it('is grey when no worker has checked in', () => {
    expect(agenticLight({ workers: [], queue: { depth: 0 } }, NOW)).toMatchObject({
      id: 'asleep',
      tone: 'muted',
    });
  });

  it('is green when a worker checked in within five minutes', () => {
    const status = { workers: [{ workerId: 'worker-1', lastSeenAt: ago(2) }], queue: { depth: 0 } };
    expect(agenticLight(status, NOW)).toMatchObject({
      id: 'awake',
      tone: 'ok',
      systemStatus: 'healthy',
    });
  });

  it('is amber when a job has waited more than a day', () => {
    const status = { workers: [], queue: { depth: 1, oldestQueuedAt: ago(25 * 60) } };
    expect(agenticLight(status, NOW)).toMatchObject({
      id: 'waiting',
      tone: 'warn',
      systemStatus: 'degraded',
    });
  });
});

describe('jobs', () => {
  it('words a queued job as waiting for the computer, and adds a failure code', () => {
    expect(jobState({ status: 'queued' }).sentence).toBe('Queued, waits for your computer.');
    expect(
      jobState({ status: 'failed', result: { error: { code: 'model-timeout' } } }).sentence
    ).toMatch(/\(model-timeout\)$/);
    expect(jobState({ status: 'strange' }).id).toBe('unknown');
  });

  it('cancels only a queued job and queues again only a finished one', () => {
    expect(canCancelJob({ status: 'queued' })).toBe(true);
    expect(canCancelJob({ status: 'claimed' })).toBe(false);
    expect(canRequeueJob({ status: 'claimed' })).toBe(false);
    for (const status of ['succeeded', 'failed', 'cancelled', 'expired']) {
      expect(canRequeueJob({ status })).toBe(true);
    }
  });

  it('finds the newest caption job for one piece of content', () => {
    const jobs = [
      { id: 'a', task: 'socialCaption', contentId: 'c1', createdAt: '2026-12-20T00:00:00Z' },
      { id: 'b', task: 'socialCaption', contentId: 'c1', createdAt: '2026-12-21T00:00:00Z' },
      { id: 'c', task: 'socialCaption', contentId: 'c2', createdAt: '2026-12-22T00:00:00Z' },
    ];
    expect(jobForContent(jobs, 'c1').id).toBe('b');
    expect(jobForContent(jobs, 'missing')).toBeNull();
  });
});

describe('engineOf', () => {
  it('reads the engine the server sent, and nothing when it could not read it', () => {
    expect(
      engineOf({ engineReadable: true, engines: { socialCaption: 'agentic' } }, 'socialCaption')
    ).toBe('agentic');
    expect(engineOf({ engineReadable: false, engines: null }, 'socialCaption')).toBeNull();
    expect(
      engineOf({ engineReadable: true, engines: { socialCaption: 'other' } }, 'socialCaption')
    ).toBeNull();
  });
});

describe('worker names and token rows', () => {
  it('accepts only the names the server accepts', () => {
    expect(isWorkerName('worker-1')).toBe(true);
    expect(isWorkerName('Worker')).toBe(false);
    expect(isWorkerName('token-1')).toBe(false);
    expect(isWorkerName('')).toBe(false);
  });

  it('keeps the newest token per worker, sorted by name', () => {
    const rows = tokenRows([
      { workerId: 'b', createdAt: '2026-12-01' },
      { workerId: 'a', createdAt: '2026-11-01' },
      { workerId: 'a', createdAt: '2026-12-01' },
    ]);
    expect(rows.map((row) => [row.workerId, row.createdAt])).toEqual([
      ['a', '2026-12-01'],
      ['b', '2026-12-01'],
    ]);
  });
});

describe('engine chip', () => {
  it('shows the label the server gave, or nothing', () => {
    expect(engineChipLabel({ id: 'agentic', label: AGENTIC_LABEL })).toBe('Agentic AI (local)');
    expect(engineChipLabel({ id: 'cloud' })).toBeNull();
    expect(engineChipLabel(undefined)).toBeNull();
  });
});

describe('error tests', () => {
  it('reads a bare 404 as an older server, but not a 404 the route answered', () => {
    expect(isServerTooOld(Object.assign(new Error('HTTP 404'), { status: 404 }))).toBe(true);
    expect(
      isServerTooOld(Object.assign(new Error('not-found — no such job'), { status: 404 }))
    ).toBe(false);
    expect(isServerTooOld(Object.assign(new Error('forbidden'), { status: 403 }))).toBe(false);
  });

  it('knows the already-queued refusal', () => {
    expect(
      isAlreadyQueued(Object.assign(new Error('already-queued — waiting'), { status: 409 }))
    ).toBe(true);
    expect(isAlreadyQueued(Object.assign(new Error('engine-not-agentic'), { status: 409 }))).toBe(
      false
    );
  });
});
