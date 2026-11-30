/**
 * The Link Hub's pure view helpers (#577).
 *
 * `isLiveRecord` and `getLiveUrl` are re-exported from lib/livePages.js rather
 * than defined here. Both hubs push the same published pages outward, so they
 * must agree about which ones exist — and until #577 each carried its own copy
 * with a comment claiming they matched.
 */
import { resolveMediaUrl } from '@/lib/functionsBase';
import { getOrderedContentImageUrls } from '@/lib/contentImages';
import { toPublicImageUrl } from '@/lib/linkie';
export { getLiveUrl, isLiveRecord } from '@/lib/livePages';

export const publicImageUrl = (url) =>
  toPublicImageUrl(url, {
    resolve: resolveMediaUrl,
    origin: typeof window === 'undefined' ? '' : window.location.origin,
  });

/** A content item's cover — the first of its ordered hero/secondary images. */
export function contentCoverImage(item) {
  const [first] = getOrderedContentImageUrls(item);
  const cover = first || (typeof item?.coverImage === 'string' ? item.coverImage : '');
  return publicImageUrl(cover);
}

/**
 * Which one thing the posts list is saying, as a single name.
 *
 * The four states are mutually exclusive, and written as four JSX guards the
 * last of them was `canWrite && !loading && !error && posts.length === 0` —
 * a four-term conjunction restating the three above it, which Qlty flagged as a
 * complex binary expression on #626. Naming the state says it once.
 *
 * @returns {'no-profile'|'loading'|'error'|'empty'|'posts'}
 */
export function listState({ canWrite, loading, error, posts }) {
  if (!canWrite) return 'no-profile';
  if (loading) return 'loading';
  if (error) return 'error';
  return posts.length === 0 ? 'empty' : 'posts';
}

/**
 * Whether the profile's posts are known. Anything that must not offer a page
 * that is already a post asks this first, because `posts` is the same empty
 * list in three different situations: still being read, read and failed, and
 * read with nothing on the profile. Only the last one means "not posted".
 *
 * One function, so the push list and the Add a Post form's Pick button
 * cannot disagree about when the posts are known.
 *
 * @param {{ loading?: boolean, error?: string }} state `loading` and `error`
 *   as useLinkiePosts answers them (a failed read is `posts: []` with `error`)
 * @returns {'reading'|'failed'|'read'}
 */
export function postsRead({ loading, error }) {
  if (loading) return 'reading';
  return error ? 'failed' : 'read';
}

/** What a Push button says while the posts could not be read. The post list shows the error and has Refresh. */
export const PUSH_POSTS_NOT_READ = 'The posts could not be read. Press Refresh on the post list.';

/**
 * Why Push cannot run for one published page, in the order the reasons are
 * worth saying. A table rather than a disjunction: `!url || !canWrite ||
 * loading || alreadyLinked || pushing` said only *that* the button was off,
 * and Qlty flagged it on #626 as a complex binary expression.
 */
const PUSH_BLOCKERS = Object.freeze([
  [(state) => !state.url, () => 'This page has no public URL'],
  [(state) => !state.canWrite, (state) => state.profileNotice || 'No Linkie profile selected'],
  // `posts` is [] while the fetch is in flight, so "already linked" cannot be
  // told apart from "not answered yet" without the flag — and lighting up Push
  // on an article already in Linkie lets a fast operator create duplicates.
  // Caught in review on #429.
  [(state) => postsRead(state) === 'reading', () => 'Checking what is already linked…'],
  // The same list is also [] after a read that failed, and for the same
  // reason Push stays off until a read has succeeded (review of #1980).
  [(state) => postsRead(state) === 'failed', () => PUSH_POSTS_NOT_READ],
  [(state) => state.alreadyLinked, () => 'Already on this Linkie profile'],
  [(state) => state.pushing, () => 'Pushing…'],
]);

/** The reason Push is disabled for this page, or '' when it can run. */
export function pushBlocker(state) {
  const blocker = PUSH_BLOCKERS.find(([holds]) => holds(state));
  return blocker ? blocker[1](state) : '';
}

/**
 * Whether a post on the profile already has exactly this address: the post's
 * `url` field, compared as it is, letter for letter. One function, so the
 * push list and the Add a Post form's Pick button answer alike.
 */
export const isPosted = (posts, url) => posts.some((post) => post.url === url);

/** What a piece says in the picker while the profile's posts are being read. */
export const PICK_NOT_YET = 'not checked yet';

/** What a piece says in the picker after a read of the profile's posts that failed. */
export const PICK_POSTS_NOT_READ = 'not checked (posts not read)';

/**
 * Why a live piece cannot be picked as a new post's address, in words that
 * read after a count in the picker's status line ("2 already posted"), or ''
 * when it can.
 *
 * The same three reasons that stop Push for a page, in the same order: the
 * profile's posts are still being read, the read failed (either way the
 * list is empty, and that must not read as "not posted"; postsRead), and a
 * post already has this address. After a failed read every piece is held
 * back until a read succeeds: Refresh above the post list reads again.
 *
 * @param {{ url: string, loading?: boolean, error?: string, posts: Array<{ url?: string }> }} state
 */
export function pickBlocker({ url, loading, error, posts }) {
  const known = postsRead({ loading, error });
  if (known === 'reading') return PICK_NOT_YET;
  if (known === 'failed') return PICK_POSTS_NOT_READ;
  return isPosted(posts, url) ? 'already posted' : '';
}
