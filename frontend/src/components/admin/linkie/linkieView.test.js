/**
 * The Links tab's list state, which decides which single thing the list area
 * says. Four mutually exclusive answers written as four JSX guards is how the
 * `canWrite && !loading && !error && posts.length === 0` conjunction came to
 * exist; these assertions are what stops it coming back.
 */
import { describe, expect, it } from 'vitest';
import {
  PUSH_POSTS_NOT_READ,
  isPosted,
  listState,
  pickBlocker,
  postsRead,
  pushBlocker,
} from './linkieView';

const base = { canWrite: true, loading: false, error: '', posts: [] };

describe('listState', () => {
  it('answers "no profile" before anything else, because nothing was asked', () => {
    // A read cannot be in flight against a profile that was never chosen, so
    // this outranks `loading` even if a stale flag says otherwise.
    expect(listState({ ...base, canWrite: false, loading: true, error: 'x' })).toBe('no-profile');
  });

  it('answers "loading" ahead of the error a previous read left behind', () => {
    expect(listState({ ...base, loading: true, error: 'stale failure' })).toBe('loading');
  });

  it('answers "error" rather than "empty" when the read failed', () => {
    // The defect this prevents: a failed read rendering as "No posts yet",
    // which reads as an answer about the profile rather than about the call.
    expect(listState({ ...base, error: 'Linkie refused' })).toBe('error');
  });

  it('tells an empty list apart from a list with posts', () => {
    expect(listState(base)).toBe('empty');
    expect(listState({ ...base, posts: [{ _id: '1' }] })).toBe('posts');
  });
});

describe('pushBlocker', () => {
  const ready = {
    url: 'https://hybridcloudworks.com/a',
    canWrite: true,
    loading: false,
    alreadyLinked: false,
    pushing: false,
    profileNotice: '',
  };

  it('lets a push through when there is nothing in the way', () => {
    expect(pushBlocker(ready)).toBe('');
  });

  it('refuses a page with no public URL before anything else', () => {
    expect(pushBlocker({ ...ready, url: '' })).toBe('This page has no public URL');
  });

  it('prefers the profile notice to its own wording when one was supplied', () => {
    expect(pushBlocker({ ...ready, canWrite: false, profileNotice: 'Key rejected' })).toBe(
      'Key rejected'
    );
    expect(pushBlocker({ ...ready, canWrite: false })).toBe('No Linkie profile selected');
  });

  it('blocks while the existing posts are still being read', () => {
    // The #429 defect: `posts` is [] until the read settles, so an article
    // already on the profile looks unlinked and a fast operator duplicates it.
    expect(pushBlocker({ ...ready, loading: true })).toBe('Checking what is already linked…');
  });

  it('stays off after a read of the posts that failed, and says so before it could say "already linked"', () => {
    // A failed read is an empty list: not loading, nothing linked, and an error.
    const failed = { ...ready, error: 'Linkie answered 401' };
    expect(pushBlocker(failed)).toBe(PUSH_POSTS_NOT_READ);
    expect(PUSH_POSTS_NOT_READ).toMatch(/could not be read/);
    expect(PUSH_POSTS_NOT_READ).toMatch(/Refresh/);
    // A page with no address, and no profile, are still said first.
    expect(pushBlocker({ ...failed, url: '' })).toBe('This page has no public URL');
    expect(pushBlocker({ ...failed, canWrite: false })).toBe('No Linkie profile selected');
    // While the retry is in flight it is "checking" again.
    expect(pushBlocker({ ...failed, loading: true })).toBe('Checking what is already linked…');
    // With no error it is as before.
    expect(pushBlocker({ ...ready, error: '' })).toBe('');
  });

  it('names the duplicate and the in-flight push, rather than only disabling', () => {
    expect(pushBlocker({ ...ready, alreadyLinked: true })).toBe('Already on this Linkie profile');
    expect(pushBlocker({ ...ready, pushing: true })).toBe('Pushing…');
  });
});

describe('isPosted, the one test for "is this address already a post"', () => {
  const posts = [{ _id: 'a', url: 'https://example.com/a-piece' }, { _id: 'b' }];

  it('is true only when a post has exactly this address', () => {
    expect(isPosted(posts, 'https://example.com/a-piece')).toBe(true);
    expect(isPosted(posts, 'https://example.com/another-piece')).toBe(false);
    // Letter for letter: a slash more or a capital is another address.
    expect(isPosted(posts, 'https://example.com/a-piece/')).toBe(false);
    expect(isPosted(posts, 'https://example.com/A-Piece')).toBe(false);
    expect(isPosted([], 'https://example.com/a-piece')).toBe(false);
  });
});

describe('postsRead, whether the posts of the profile are known', () => {
  it('is "reading" while a read is under way, whatever the last one said', () => {
    expect(postsRead({ loading: true, error: '' })).toBe('reading');
    expect(postsRead({ loading: true, error: 'Linkie answered 401' })).toBe('reading');
  });

  it('is "failed" after a read that failed, and "read" after one that did not', () => {
    expect(postsRead({ loading: false, error: 'Linkie answered 401' })).toBe('failed');
    expect(postsRead({ loading: false, error: '' })).toBe('read');
    expect(postsRead({})).toBe('read');
  });
});

describe('pickBlocker', () => {
  const posts = [{ _id: 'a', url: 'https://example.com/a-piece' }];
  const url = 'https://example.com/a-piece';

  it('lets a piece be picked when no post has its address', () => {
    expect(pickBlocker({ url: 'https://example.com/another-piece', loading: false, posts })).toBe(
      ''
    );
    expect(pickBlocker({ url, loading: false, posts: [] })).toBe('');
  });

  it('names a piece that is already a post, in words that read after a count', () => {
    expect(pickBlocker({ url, loading: false, posts })).toBe('already posted');
  });

  it('waits until the posts have been read: an empty list in flight is not "not posted"', () => {
    expect(pickBlocker({ url, loading: true, posts: [] })).toBe('not checked yet');
    expect(pickBlocker({ url: 'https://example.com/another-piece', loading: true, posts })).toBe(
      'not checked yet'
    );
  });

  it('holds every piece back after a read of the posts that failed, with a reason of its own', () => {
    const failed = { loading: false, error: 'Linkie answered 401', posts: [] };
    expect(pickBlocker({ ...failed, url })).toBe('not checked (posts not read)');
    expect(pickBlocker({ ...failed, url: 'https://example.com/another-piece' })).toBe(
      'not checked (posts not read)'
    );
    // Not "already posted": nothing is known about the piece.
    expect(pickBlocker({ ...failed, url })).not.toMatch(/already posted/);
    // The retry is in flight, then lands.
    expect(pickBlocker({ ...failed, loading: true, url })).toBe('not checked yet');
    expect(pickBlocker({ loading: false, error: '', posts, url })).toBe('already posted');
    expect(pickBlocker({ loading: false, error: '', posts: [], url })).toBe('');
  });
});
