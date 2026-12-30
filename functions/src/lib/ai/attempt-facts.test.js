/**
 * The facts a usage row carries about its attempt (attempt-facts.js): a time,
 * a place in the chain, and failures as one of four fixed words.
 */
import { describe, expect, it } from 'vitest';
import { ATTEMPT_FAILURES, failureCode, stampAttempt } from './attempt-facts.js';
import { answerError } from './answer-check.js';

describe('failureCode', () => {
  it('is always one of the four words', () => {
    const errors = [
      null,
      undefined,
      new Error('anything a provider wrote'),
      Object.assign(new Error('x'), { status: 500 }),
      Object.assign(new Error('x'), { status: 408 }),
      answerError('foundry', 'cut-off'),
      answerError('gemini', 'blocked'),
    ];
    for (const error of errors) expect(ATTEMPT_FAILURES).toContain(failureCode(error));
  });

  it('names a timeout, a cut-off answer, a refusal and everything else', () => {
    expect(failureCode(Object.assign(new Error('timeout after 60000 ms'), { status: 408 }))).toBe('timeout');
    expect(failureCode(Object.assign(new Error('x'), { code: 'AI_BUDGET_EXHAUSTED', status: 504 }))).toBe('timeout');
    expect(failureCode(answerError('anthropic', 'cut-off'))).toBe('cut-off');
    for (const kind of ['refused', 'blocked', 'bad-shape', 'unfinished', 'empty']) {
      expect(failureCode(answerError('anthropic', kind)), kind).toBe('refused');
    }
    for (const status of [400, 413, 422]) expect(failureCode({ status }), String(status)).toBe('refused');
    for (const status of [401, 403, 404, 429, 500, 503, 529]) expect(failureCode({ status }), String(status)).toBe('error');
  });
});

describe('stampAttempt', () => {
  it('marks the first provider with its time and place, and nothing about a backup', () => {
    const entry = { provider: 'anthropic' };
    stampAttempt([entry], { elapsedMs: 1234.6, position: 1 });
    expect(entry).toEqual({ provider: 'anthropic', elapsedMs: 1235, chainPosition: 1 });
  });

  it('marks a backup, with the word for why the step before it failed', () => {
    const entry = { provider: 'foundry' };
    stampAttempt([entry], { elapsedMs: 10, position: 2, previous: answerError('anthropic', 'cut-off') });
    expect(entry).toEqual({ provider: 'foundry', elapsedMs: 10, chainPosition: 2, fallback: true, fallbackReason: 'cut-off' });
  });

  it('marks an attempt that failed, and never writes a negative time', () => {
    const entry = { provider: 'anthropic' };
    stampAttempt([entry], { elapsedMs: -5, position: 1, error: Object.assign(new Error('x'), { status: 408 }) });
    expect(entry).toEqual({ provider: 'anthropic', elapsedMs: 0, chainPosition: 1, failure: 'timeout' });
  });

  it('does nothing when the step added no entry', () => {
    expect(() => stampAttempt([], { elapsedMs: 1, position: 1 })).not.toThrow();
  });
});
