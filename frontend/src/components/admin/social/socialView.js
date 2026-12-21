/**
 * The Social Hub's pure view helpers and its platform table (#575).
 *
 * Everything here is a function of its arguments — no React, no fetch — so a
 * tab component can be read for what it renders rather than for how it derives
 * what it renders.
 */
import { brandIconFor } from '@/components/shared/BrandIcon';
import { toMillis } from '@/lib/dateUtils';
import { getLiveUrl, isLiveRecord } from '@/lib/livePages';

export { getLiveUrl, isLiveRecord };

// Real brand marks, not stand-ins (#498). lucide-react v1 dropped its brand
// icons and this map had been using a chain link, an @, two heads and a
// camera in their place — and had no entry at all for Threads, which joined
// the workspace after it was written. With three accounts of near-identical
// names the owner could not tell which chip was which, which is the one job
// an icon has here.
//
// `color` is the network's own brand colour and goes on its mark only, never
// on a card, a chip or a word. A network whose mark is black or white takes
// the page's ink instead.
export const PLATFORM_META = {
  linkedin: {
    label: 'LinkedIn',
    Icon: brandIconFor('linkedin'),
    color: 'text-[#0A66C2]',
  },
  twitter: {
    label: 'X / Twitter',
    Icon: brandIconFor('twitter'),
    color: 'text-foreground',
  },
  facebook: {
    label: 'Facebook',
    Icon: brandIconFor('facebook'),
    color: 'text-[#1877F2]',
  },
  instagram: {
    label: 'Instagram',
    Icon: brandIconFor('instagram'),
    color: 'text-[#E1306C]',
  },
  threads: {
    label: 'Threads',
    Icon: brandIconFor('threads'),
    color: 'text-foreground',
  },
  youtube: {
    label: 'YouTube',
    Icon: brandIconFor('youtube'),
    color: 'text-[#FF0000]',
  },
};

export function getLiveTitle(item) {
  return item.Title || item.title || 'Untitled';
}

export function getRecency(item) {
  return Math.max(
    toMillis(item?.publishedDate),
    toMillis(item?.datePublished),
    toMillis(item?.['Published At']),
    toMillis(item?.blogPublishedAt),
    toMillis(item?.publishedAt),
    toMillis(item?.updatedAt),
    toMillis(item?.createdAt)
  );
}

/**
 * The live pages from one or more merged reads, de-duplicated by public URL,
 * newest first. Two reads can name the same page — the content container and
 * the legacy blogs container both do — and a duplicate in the picker is a post
 * scheduled twice.
 */
export function selectLivePages(merged, limit = 50) {
  const seen = new Set();
  const live = [];
  for (const item of merged) {
    if (!isLiveRecord(item)) continue;
    const url = getLiveUrl(item);
    const key = (url || `${item.__source}:${item.id}`).trim().toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    live.push(item);
  }
  live.sort((a, b) => getRecency(b) - getRecency(a));
  return live.slice(0, limit);
}

/**
 * The address of the piece chosen in the composer: the one rule for a live
 * piece's address (getLiveUrl, #1991), so the caption links the page Live
 * Pages and the pickers name. It used to join the site's address to the
 * curated path or `slugPageUrl` with no slash between, which doubled a
 * `slugPageUrl` that already held a whole address.
 */
export function getSelectedContentUrl(selectedContent) {
  return getLiveUrl(selectedContent);
}

export function getScheduleValidationError({ ready, caption, selectedAccountIds }) {
  if (!ready) return 'Publer not configured';
  if (!caption.trim()) return 'Caption required';
  if (selectedAccountIds.length === 0) return 'Select at least one account';
  return '';
}

export function getScheduleValidationDescription(validationError) {
  if (validationError === 'Publer not configured') return 'Connect it on the Accounts tab.';
  if (validationError === 'Caption required') return 'Write a caption before scheduling.';
  return '';
}

export function buildScheduledPosts({ selectedAccountIds, accounts, text, scheduledTime }) {
  return selectedAccountIds.map((accountId) => {
    const account = accounts.find((a) => a.id === accountId);
    const provider = account?.provider?.toLowerCase() || 'linkedin';
    return {
      networks: {
        [provider]: { type: 'status', text },
      },
      accounts: [
        {
          id: accountId,
          ...(scheduledTime ? { scheduled_at: scheduledTime } : {}),
        },
      ],
    };
  });
}

/** The first non-empty string among `values`, or `fallback`: Publer fields are not always strings. */
export const firstText = (values, fallback = '') =>
  values.find((value) => typeof value === 'string' && value.trim()) ?? fallback;

/**
 * A readable date, or a dash. `Intl.DateTimeFormat#format` THROWS a RangeError
 * on an invalid date, so one malformed timestamp took the whole page down.
 */
export function fmtDate(value) {
  if (!value) return '—';
  const d = value?.toDate ? value.toDate() : new Date(value);
  if (!(d instanceof Date) || Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(d);
}

/** The platforms with at least one connected account, in PLATFORM_META order. */
export function connectedPlatformIds(accounts) {
  const connected = new Set(
    (accounts || []).map((account) => account.provider?.toLowerCase()).filter(Boolean)
  );
  return Object.keys(PLATFORM_META).filter((id) => connected.has(id));
}

/**
 * The platform names (`linkedin`, `x`) of the chosen accounts, once each, for
 * a caption prompt. An account id is never a platform name: the caption
 * route used to be sent the ids here, so its prompt named no real network.
 * An account with no known provider is left out rather than sent as its id.
 */
export function platformNamesFor(selectedAccountIds, accounts) {
  const byId = new Map((accounts || []).map((account) => [account.id, account]));
  const names = (selectedAccountIds || [])
    .map((id) => byId.get(id)?.provider?.toLowerCase())
    .filter(Boolean);
  return [...new Set(names)];
}

/** The day an ISO/epoch timestamp falls on, as `YYYY-MM-DD`, or '' if unreadable. */
export function dayKey(value) {
  const ms = toMillis(value);
  if (!ms) return '';
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** A day heading: "Mon, Sep 15", or "Undated" for a post with no usable stamp. */
export function dayLabel(key) {
  if (!key) return 'Undated';
  const d = new Date(`${key}T00:00:00`);
  if (Number.isNaN(d.getTime())) return 'Undated';
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  }).format(d);
}

/** When Publer says a post went out. Its own `published_at` first. */
export function postWhen(post) {
  return post?.published_at || post?.scheduled_at || post?.created_at;
}

/**
 * Posts grouped into days, newest day first, for the Published calendar (#575).
 *
 * Undated posts are their own group at the end rather than dropped: a post
 * Publer returned with no timestamp still published, and losing it from the
 * history would be the worse error.
 */
export function groupByDay(posts) {
  const days = new Map();
  for (const post of posts) {
    const key = dayKey(postWhen(post));
    if (!days.has(key)) days.set(key, []);
    days.get(key).push(post);
  }
  return [...days.entries()]
    .sort(([a], [b]) => {
      if (a === b) return 0;
      // '' (undated) sorts last whichever side it is on.
      if (!a) return 1;
      if (!b) return -1;
      return a < b ? 1 : -1;
    })
    .map(([key, items]) => ({ key, label: dayLabel(key), posts: items }));
}

/**
 * Per-account outcomes for one published post, when Publer sent them.
 *
 * Only fields that are present are reported. An account with no state is
 * listed with an empty one rather than assumed to have succeeded — this hub
 * has already shipped a bug (#463) where a job whose every account failed was
 * reported as a success, and inventing a state here is the same mistake one
 * layer up.
 */
export function postResults(post) {
  const accounts = Array.isArray(post?.accounts) ? post.accounts : [];
  return accounts.map((account) => ({
    id: firstText([account?.id], ''),
    name: firstText([account?.name, account?.id], 'account'),
    provider: firstText([account?.provider, account?.network]),
    state: firstText([account?.state, account?.status]),
    error: firstText([account?.error, account?.message, account?.failure]),
  }));
}
