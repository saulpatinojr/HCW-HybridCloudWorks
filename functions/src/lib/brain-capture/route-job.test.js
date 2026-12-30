import { describe, expect, it, vi } from 'vitest';
import { memoryStore } from '../../../test/memory-store.js';
import { JOBS_CONTAINER } from '../jobs.js';
import {
  MAX_DEFERRALS,
  MAX_ROUTE_ATTEMPTS,
  ROUTE_JOB_TYPE,
  createRoutingQueuer,
  routePayload,
  runRouteJob,
} from './route-job.js';
import { RouteLaterError } from './same-words.js';

const NOW = new Date('2026-12-29T10:00:00.000Z');
const ID = 'candidate_cap_0123456789abcdef0123456789abcdef01234567';

function setup({ route = async () => ({ outcome: 'admitted' }), paused = false, overCap = false } = {}) {
  const store = memoryStore();
  store.incrementIf = vi.fn(async () => {
    throw Object.assign(new Error('not found'), { code: 404 });
  });
  if (overCap) {
    store.createDoc = vi.fn(async () => {
      throw Object.assign(new Error('exists'), { code: 409 });
    });
    store.replaceDocIfMatch = vi.fn(async () => {
      throw Object.assign(new Error('changed'), { code: 412 });
    });
  }
  const router = { isPaused: vi.fn(async () => paused), route: vi.fn(route) };
  const enqueue = vi.fn();
  let n = 0;
  const deps = { router, store, now: () => NOW, uuid: () => `job-${++n}`, enqueue, log: { warn: vi.fn() } };
  return { store, router, enqueue, deps };
}

const jobsIn = (store) => store.upsertDoc.mock.calls.filter(([container]) => container === JOBS_CONTAINER).map(([, doc]) => doc);

describe('runRouteJob', () => {
  it('routes the capture its payload names', async () => {
    const { router, deps } = setup();
    expect(await runRouteJob({ candidateId: ID }, deps)).toEqual({ outcome: 'admitted' });
    expect(router.route).toHaveBeenCalledWith(ID);
  });

  it('refuses a payload that does not name a capture', async () => {
    const { deps } = setup();
    await expect(runRouteJob({ candidateId: 'note-1' }, deps)).rejects.toThrow(/does not name a capture/);
    expect(routePayload({})).toBeNull();
  });

  it('does nothing while paused: no count, no route', async () => {
    const { router, store, deps } = setup({ paused: true });
    expect(await runRouteJob({ candidateId: ID }, deps)).toEqual({ outcome: 'paused' });
    expect(router.route).not.toHaveBeenCalled();
    expect(store.createDoc).not.toHaveBeenCalled();
  });

  it('tries a failed run again as a new job, and gives up after the last try with the capture still received', async () => {
    const failing = setup({ route: async () => Promise.reject(new Error('store down')) });
    expect(await runRouteJob({ candidateId: ID, attempt: 0 }, failing.deps)).toEqual({ outcome: 'retrying' });
    const [next] = jobsIn(failing.store);
    expect(next).toMatchObject({ type: ROUTE_JOB_TYPE, status: 'queued', payload: { candidateId: ID, attempt: 1, deferrals: 0 } });
    expect(failing.enqueue).toHaveBeenCalledWith({ jobId: next.id, type: ROUTE_JOB_TYPE });

    // The last try is left to the sweeper, so it falls outside a short outage.
    const second = setup({ route: async () => Promise.reject(new Error('store down')) });
    expect(await runRouteJob({ candidateId: ID, attempt: 1 }, second.deps)).toEqual({ outcome: 'retrying' });
    expect(jobsIn(second.store)[0].payload.attempt).toBe(2);
    expect(second.enqueue).not.toHaveBeenCalled();

    const last = setup({ route: async () => Promise.reject(new Error('store down')) });
    await expect(runRouteJob({ candidateId: ID, attempt: MAX_ROUTE_ATTEMPTS - 1 }, last.deps)).rejects.toThrow(
      `after ${MAX_ROUTE_ATTEMPTS} tries; it stays received`,
    );
    expect(jobsIn(last.store)).toHaveLength(0);
  });

  it('tries again when the first read, or the count, meets a brief fault', async () => {
    const reading = setup();
    reading.router.isPaused.mockRejectedValue(Object.assign(new Error('busy'), { code: 503 }));
    expect(await runRouteJob({ candidateId: ID }, reading.deps)).toEqual({ outcome: 'retrying' });
    expect(jobsIn(reading.store)).toHaveLength(1);

    const counting = setup();
    counting.store.incrementIf.mockRejectedValue(Object.assign(new Error('busy'), { code: 503 }));
    expect(await runRouteJob({ candidateId: ID }, counting.deps)).toEqual({ outcome: 'retrying' });
    expect(counting.router.route).not.toHaveBeenCalled();
    expect(jobsIn(counting.store)).toHaveLength(1);
  });

  it('waits over the hourly cap: a new job without a message, so the job sweeper starts it later', async () => {
    const { router, store, enqueue, deps } = setup({ overCap: true });
    expect(await runRouteJob({ candidateId: ID, deferrals: 2 }, deps)).toEqual({ outcome: 'deferred' });
    expect(router.route).not.toHaveBeenCalled();
    expect(jobsIn(store)[0].payload).toEqual({ candidateId: ID, attempt: 0, deferrals: 3 });
    expect(enqueue).not.toHaveBeenCalled();
  });

  it('waits, without spending a try, while another capture with the same words is half-way through', async () => {
    const { store, enqueue, deps } = setup({ route: async () => Promise.reject(new RouteLaterError()) });
    expect(await runRouteJob({ candidateId: ID, attempt: 1 }, deps)).toEqual({ outcome: 'deferred' });
    expect(jobsIn(store)[0].payload).toEqual({ candidateId: ID, attempt: 1, deferrals: 1 });
    expect(enqueue).not.toHaveBeenCalled();
  });

  it('stops waiting after MAX_DEFERRALS, leaving the capture received', async () => {
    const { store, deps } = setup({ overCap: true });
    expect(await runRouteJob({ candidateId: ID, deferrals: MAX_DEFERRALS }, deps)).toEqual({ outcome: 'left-received' });
    expect(jobsIn(store)).toHaveLength(0);
  });
});

describe('createRoutingQueuer', () => {
  it('writes a queued routing job and sends its message when the route has a queue', async () => {
    const store = memoryStore();
    const send = vi.fn();
    await createRoutingQueuer(store, { now: () => NOW, uuid: () => 'job-1', send })({ id: ID });
    expect(jobsIn(store)[0]).toMatchObject({ id: 'job-1', type: ROUTE_JOB_TYPE, status: 'queued', payload: { candidateId: ID } });
    expect(send).toHaveBeenCalledWith({ jobId: 'job-1', type: ROUTE_JOB_TYPE });
  });

  it('only writes the job where the route has no queue (the sweeper starts it)', async () => {
    const store = memoryStore();
    await createRoutingQueuer(store, { now: () => NOW, uuid: () => 'job-1' })({ id: ID });
    expect(jobsIn(store)).toHaveLength(1);
  });
});
