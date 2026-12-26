import { describe, expect, it } from 'vitest';
import { isMissingRoute } from './serverRoute';

const failure = (status, message) => Object.assign(new Error(message), { status });

describe('isMissingRoute', () => {
  it('is a bare 404, never an answer of the server’s own or another failure', () => {
    const bare = 'cms/intro-music failed with HTTP 404. Try again or check the logs.';
    expect(isMissingRoute(failure(404, bare))).toBe(true);
    expect(isMissingRoute(failure(404, 'That article was not found.'))).toBe(false);
    expect(isMissingRoute(failure(500, 'x failed with HTTP 500. Try again.'))).toBe(false);
    expect(isMissingRoute(undefined)).toBe(false);
  });
});
