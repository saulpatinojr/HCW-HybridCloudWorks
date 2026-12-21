import { describe, it, expect } from 'vitest';
import { contentHashOf, deepReviewRefusal, deepReviewState, reviewedText } from './model.js';

const NOW = new Date('2026-12-20T12:00:00Z');
const now = () => NOW;
const base = { id: 'x', title: 'T', postContent: '## A\n\nBody.' };
const withReview = (review, doc = base) => ({ ...doc, deepReview: { contentHash: contentHashOf(doc), ...review } });

describe('the Deep review gate', () => {
  it('lets a draft with no review through', () => {
    expect(deepReviewState(base, now)).toMatchObject({ state: 'none', blocks: false });
    expect(deepReviewRefusal(base, now)).toBeNull();
  });

  it('blocks on CHANGES_REQUIRED, even after the text changed', () => {
    const doc = withReview({ status: 'complete', verdict: 'CHANGES_REQUIRED', summary: { blocking: 2 } });
    expect(deepReviewRefusal(doc, now)).toMatch(/asked for changes \(2 blocking findings\)/);
    const edited = { ...doc, postContent: '## A\n\nFixed.' };
    expect(deepReviewState(edited, now)).toMatchObject({ blocks: true, stale: true });
    expect(deepReviewRefusal(edited, now)).toMatch(/new run will read your fixes/);
  });

  it('blocks on a failed review: a failure is never a pass', () => {
    expect(deepReviewRefusal(withReview({ status: 'failed', error: 'x' }), now)).toMatch(/does not count as a pass/);
  });

  it('blocks while running, and reads a review running for over 20 minutes as failed', () => {
    const running = withReview({ status: 'running', startedAt: '2026-12-20T11:55:00Z' });
    expect(deepReviewState(running, now)).toMatchObject({ state: 'running', blocks: true });
    const dead = withReview({ status: 'running', startedAt: '2026-12-20T11:30:00Z' });
    expect(deepReviewState(dead, now)).toMatchObject({ state: 'failed', blocks: true });
    // A start in the future was not written by the job; it must not hold the draft forever.
    const planted = withReview({ status: 'running', startedAt: '2027-12-20T11:30:00Z' });
    expect(deepReviewState(planted, now)).toMatchObject({ state: 'failed' });
  });

  it('lets both sign-offs through, stale or not', () => {
    for (const verdict of ['SIGN_OFF', 'SIGN_OFF_WITH_FIXES']) {
      const doc = withReview({ status: 'complete', verdict });
      expect(deepReviewRefusal(doc, now), verdict).toBeNull();
      expect(deepReviewState({ ...doc, title: 'Changed' }, now)).toMatchObject({ stale: true, blocks: false });
    }
  });

  it('blocks a complete review with no verdict it knows', () => {
    expect(deepReviewRefusal(withReview({ status: 'complete', verdict: 'pass' }), now)).toMatch(/no verdict/);
  });

  it('reads the body the publish gate reads', () => {
    expect(reviewedText({ postContent: 'P', blogDraft: 'B' }).body).toBe('P');
    expect(contentHashOf(base)).toHaveLength(16);
    expect(contentHashOf(base)).not.toBe(contentHashOf({ ...base, postContent: 'other' }));
  });
});
