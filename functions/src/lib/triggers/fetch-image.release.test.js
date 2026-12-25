/** fetchImage lets go of every connection it opens, whether or not it reads the answer. */
import { describe, expect, it, vi } from 'vitest';
import { fetchImage } from './fetch-image.js';

const PNG = { 'content-type': 'image/png' };

/** Runs fetchImage over the given answers; each records its dispatcher and whether its body was cancelled. */
async function run(answers) {
  const hops = [];
  const fetch = vi.fn(async (_url, { dispatcher }) => {
    const { status, headers } = answers[hops.length];
    const cancel = vi.fn(async () => {});
    hops.push({ dispatcher, cancel });
    return {
      status,
      headers: new Headers(headers),
      body: { cancel },
      arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer,
    };
  });
  const resolve = async () => ({ address: '93.184.216.34' });
  const outcome = await fetchImage('https://example.com/a.png', { fetch, resolve, maxBytes: 100 }).catch((e) => e);
  return { outcome, hops };
}

describe('fetchImage releases its connections', () => {
  it.each([
    ['an image it keeps', [{ status: 200, headers: PNG }]],
    ['a type it refuses', [{ status: 200, headers: { 'content-type': 'text/html' } }]],
    ['a picture that says it is too large', [{ status: 200, headers: { ...PNG, 'content-length': '101' } }]],
    ['an error page', [{ status: 404 }]],
    ['a redirect and the image behind it', [{ status: 302, headers: { location: '/b.png' } }, { status: 200, headers: PNG }]],
  ])('after %s', async (_what, answers) => {
    const { outcome, hops } = await run(answers);
    expect(outcome).toBeDefined();
    expect(hops).toHaveLength(answers.length);
    for (const { dispatcher, cancel } of hops) {
      expect(cancel).toHaveBeenCalledTimes(1);
      expect(dispatcher.closed).toBe(true);
    }
  });
});
