/**
 * The registrations behind captures (#2476): a stored capture starts its
 * routing job at once only when the route that stored it can send a queue
 * message, and the Functions host gives that only to a function that declares
 * the output. No other route of the Agent Content API may send one.
 */
import { describe, expect, it, vi } from 'vitest';

const registrations = new Map();
vi.mock('@azure/functions', () => ({
  output: { storageQueue: (options) => ({ type: 'queue', ...options }) },
}));
vi.mock('../lib/auth/http-route.js', () => ({
  httpRouteByMethod: (name, options) => registrations.set(name, options),
}));

const { JOBS_QUEUE } = await import('../lib/jobs.js');
const { AGENT_CONTENT_ROUTES } = await import('./agent-content-http.js');

describe('the Agent Content API registrations', () => {
  it('give the jobs queue to the two routes that can store a capture, and to no other', () => {
    const withQueue = [...registrations].filter(([, options]) => options.extraOutputs).map(([name]) => name);
    expect(withQueue.sort()).toEqual(['agentContentBrainCandidates', 'agentContentMcp']);
    for (const name of withQueue) {
      expect(registrations.get(name).extraOutputs).toEqual([
        { type: 'queue', queueName: JOBS_QUEUE, connection: 'AzureWebJobsStorage' },
      ]);
    }
  });

  it('register every route of the list once', () => {
    for (const [name] of AGENT_CONTENT_ROUTES) expect(registrations.has(name)).toBe(true);
  });
});
