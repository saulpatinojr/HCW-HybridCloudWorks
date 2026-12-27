import React, { useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { useLocation } from 'react-router';
import EpisodePlayer from '@/components/podcast/EpisodePlayer';
import FilterChips from '@/components/shared/FilterChips';
import PageIntro from '@/components/shared/PageIntro';
import useAudioEpisodes from '@/hooks/useAudioEpisodes';
import { useProvider, useProviderConfig } from '@/context/ProviderContext';
import { formatSeconds, SOURCE, SOURCE_LABELS, stripHtml } from '@/lib/audioEpisodes';
import { safeUrl } from '@/lib/safeUrl';

const PLATFORM_LOGOS = {
  spotify: '/icons/logos/spotify.png',
  apple: '/icons/logos/apple-podcast.png',
  amazon: '/icons/logos/AmazonMusic.png',
  youtube: '/icons/logos/youtube.svg',
  rss: '/icons/logos/rss.svg',
};

/** Each provider's name, as the page's heading and its shared link say it. */
const PROVIDER_META = {
  aws: { name: 'AWS', ogName: 'AWS' },
  azure: { name: 'Azure', ogName: 'Azure' },
  gcp: { name: 'Google Cloud', ogName: 'Google Cloud' },
  github: { name: 'GitHub' },
  terraform: { name: 'Terraform' },
  finops: { name: 'FinOps' },
  vmware: { name: 'VMware' },
  ansible: { name: 'Red Hat Ansible' },
  docker: { name: 'Docker' },
};

/** Deliberately generic. See where it is used. */
const FALLBACK_META = { name: 'Podcast' };

/**
 * Last resort only. Prefer the prop or the router context.
 *
 * This used to be the ONLY source, with an incomplete list and `github` as the
 * default, so /vmware/audio and /ansible/audio served pages titled "GitHub
 * Podcast" at HTTP 200 on indexable URLs (#183). Sniffing the path re-derives
 * what the router already knows, and it failed by silently adopting another
 * provider's identity rather than by being visibly unset.
 */
function detectProvider(pathname) {
  const match = /^\/([a-z-]+)(?:\/|$)/.exec(pathname || '');
  return match ? match[1] : null;
}

/**
 * The subscribe box. Renders nothing when no platform has a link: an empty
 * "Subscribe Now" box reads as broken UI (#348). Kept out of the page
 * component so the page stays under the complexity ceiling.
 */
function SubscribeSidebar({ platforms, urlFor }) {
  if (platforms.length === 0) return null;
  return (
    <aside className="h-fit rounded-xl bg-low p-6 lg:sticky lg:top-6">
      <h2 className="type-card-title text-ink">Subscribe Now</h2>
      <p className="mt-2 text-ink-2">Get new episodes delivered to your favorite podcast app.</p>
      <div className="mt-6 space-y-2">
        {platforms.map((platform) => (
          <a
            key={platform.key}
            href={urlFor(platform)}
            target="_blank"
            rel="noopener noreferrer"
            className="flex min-h-12 w-full items-center gap-3 rounded-btn border border-border bg-card px-4 font-semibold text-ink transition-colors hover:bg-mid"
          >
            <img
              src={PLATFORM_LOGOS[platform.key]}
              alt={platform.name}
              loading="lazy"
              decoding="async"
              width="20"
              height="20"
              className="size-5 shrink-0 object-contain"
            />
            {platform.name}
          </a>
        ))}
      </div>
    </aside>
  );
}

/** An episode's cover in the list, or a plain tile when it has none. */
function EpisodeImage({ image, title }) {
  // Decide on the sanitised value: an unsafe URL gets the placeholder, not
  // an <img> with no src.
  const src = safeUrl(image);
  if (src) {
    return (
      <img
        src={src}
        alt={title}
        loading="lazy"
        decoding="async"
        className="size-14 shrink-0 rounded-md object-cover"
      />
    );
  }
  return (
    <div className="flex size-14 shrink-0 items-center justify-center rounded-md bg-mid">
      <span aria-hidden="true" className="material-symbols-outlined icon-24 text-ink-2">
        podcasts
      </span>
    </div>
  );
}

/**
 * Filter order, which is also the order the list itself leads with: the site's
 * show, then this provider's feed, then the study episodes.
 */
const FILTER_ORDER = [SOURCE.main, SOURCE.host, SOURCE.listenAndLearn];

/**
 * The filter chips this list needs: none at all below two sources, otherwise
 * `All` and one chip per source PRESENT.
 *
 * Present, not possible. A chip for a source with no rows filters the list to
 * nothing and reads as a page that lost its episodes — and which sources a
 * page has is now a real question rather than a fixed pair, since a provider
 * with no feed of its own still shows the site's show.
 */
export function sourceFilters(episodes) {
  const present = FILTER_ORDER.filter((key) => episodes.some((episode) => episode.source === key));
  if (present.length < 2) return [];
  return [
    { key: 'all', label: 'All' },
    ...present.map((key) => ({ key, label: SOURCE_LABELS[key] })),
  ];
}

/** The sources this page has, named in the order the list leads with them. */
function heroSources(episodes, providerName) {
  const phrases = {
    [SOURCE.main]: "the site's show",
    [SOURCE.host]: `the ${providerName} feed`,
    [SOURCE.listenAndLearn]: `the Listen & Learn study episodes for ${providerName} certifications`,
  };
  return FILTER_ORDER.filter((key) => episodes.some((episode) => episode.source === key)).map(
    (key) => phrases[key]
  );
}

/** `a`, `a and b`, `a, b, and c`. */
function joinPhrases(phrases) {
  if (phrases.length <= 1) return phrases[0] ?? '';
  if (phrases.length === 2) return `${phrases[0]} and ${phrases[1]}`;
  return `${phrases.slice(0, -1).join(', ')}, and ${phrases.at(-1)}`;
}

/**
 * The sentence under the title, naming the sources the page ACTUALLY has.
 *
 * It used to name the provider's feed unconditionally, which was true of every
 * page only for as long as a provider feed was the only thing a page could
 * hold. It is not any more, and the page it is wrong on is the one this whole
 * change exists to produce: a provider with no feed of its own, showing the
 * site's show. Promising a reader an "{Azure} feed" that no row on the page
 * came from is the same class of mistake as an empty Subscribe box (#348) —
 * copy describing a page other than the one being rendered.
 *
 * "in one place" goes with more than one source, for the same reason: it is a
 * claim about bringing things together, and one thing is not gathered.
 */
export function heroBlurb(episodes, providerName) {
  const base = `Deep-dive podcast discussions on ${providerName} architecture, patterns, and enterprise solutions`;
  const sources = heroSources(episodes, providerName);
  if (sources.length === 0) return `${base}.`;
  return `${base}: ${joinPhrases(sources)}${sources.length > 1 ? ', in one place' : ''}.`;
}

/**
 * A source chip on a list row. Listen & Learn rows say which exam; feed rows
 * say they came from the show. The label is the row's `sourceLabel`, set by
 * lib/audioEpisodes.js, so the page never inspects a document.
 */
function SourceChip({ episode }) {
  return <span className="whitespace-nowrap font-semibold">{episode.sourceLabel}</span>;
}

/** The rows a source filter leaves in the list. */
function visibleFor(episodes, filter) {
  return filter === 'all' ? episodes : episodes.filter((e) => e.source === filter);
}

/**
 * The player follows the list it sits above: a selection the filter hides
 * gives way to the first visible episode rather than playing something the
 * list no longer shows.
 */
function featuredFor(visible, selectedId) {
  return (selectedId ? visible.find((e) => e.id === selectedId) : null) ?? visible[0] ?? null;
}

export default function SharedPodcastPage({ provider: providerProp } = {}) {
  const { pathname } = useLocation();
  const ctxProvider = useProvider();
  // Prop, then router context, then the path. The first two know the answer;
  // the third is a guess, reached only when both are absent.
  const provider = providerProp || ctxProvider || detectProvider(pathname);
  // A generic podcast page is wrong in a way a reader can see. Another
  // provider's name and colours is wrong in a way that looks deliberate.
  const meta = PROVIDER_META[provider] || FALLBACK_META;
  const podcastConfig = useProviderConfig();
  // Both audio systems, one list (#349): the host's ingested feed and the
  // published Listen & Learn episodes for this provider, newest first.
  const { episodes, feedUrl, loading } = useAudioEpisodes(provider);

  const [selectedId, setSelectedId] = useState(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [filter, setFilter] = useState('all');

  const visible = visibleFor(episodes, filter);
  const featured = featuredFor(visible, selectedId);
  const featuredId = featured?.id ?? null;

  // Pin the selection the moment playback starts. The two sources answer
  // independently (useAudioEpisodes), so the list can re-sort after the page
  // has settled — and until a row is clicked the featured episode is only
  // `visible[0]`, so a later arrival at the top would remount the player and
  // stop the audio under the listener. Before playback a re-sort is free to
  // move the featured episode; that is what keeps the newest one there.
  // A plain function, like the two handlers below: a useCallback here reads
  // `featuredId`, which the React Compiler will not accept as a preservable
  // manual memoization (react-hooks/preserve-manual-memoization).
  function onPlayingChange(playing) {
    setIsPlaying(playing);
    if (playing) setSelectedId((current) => current ?? featuredId);
  }

  // The player is stateful and cannot be paused from here, so the page-level
  // flag is reset only when the featured episode actually changes — that is
  // when the player remounts paused. A filter that keeps the featured
  // episode, or a click on the row already playing, leaves audio running and
  // the indicator with it; otherwise the list would say "stopped" over a
  // player that is not.
  function selectEpisode(id) {
    setSelectedId(id);
    if (id !== featured?.id) setIsPlaying(false);
  }
  function selectFilter(key) {
    const next = featuredFor(visibleFor(episodes, key), selectedId);
    setFilter(key);
    if (next?.id !== featured?.id) setIsPlaying(false);
  }

  const filters = sourceFilters(episodes);

  const platforms = [
    { key: 'spotify', name: 'Spotify' },
    { key: 'apple', name: 'Apple Podcasts' },
    { key: 'amazon', name: 'Amazon Music' },
    { key: 'youtube', name: 'YouTube' },
    { key: 'rss', name: 'RSS feed' },
  ];
  // Only platforms with a link are offered, and the whole sidebar goes when
  // there are none: an empty "Subscribe Now" box reads as broken UI (#348).
  // The RSS link is the feed the ingest timer reads (admin_config/
  // podcast_feeds, served on GET public/podcasts), so the button and the
  // list beside it cannot name two different feeds; the static config is a
  // fallback only. `feedUrl` is already this provider's feed or, where it has
  // none, the site's show — useAudioEpisodes resolves that, because it is the
  // hook that knows which rows the list is showing.
  // Sanitised here rather than at the `href`, so one call covers both uses:
  // the filter below decides which buttons exist, and the sidebar renders the
  // same value. An unsafe scheme in a provider config or a seeded feed URL
  // therefore removes the button instead of becoming a clickable link.
  const subscribeUrlFor = (platform) =>
    safeUrl(
      platform.key === 'rss'
        ? feedUrl || podcastConfig?.podcast?.feedUrl
        : podcastConfig?.podcast?.subscribeLinks?.[platform.key]
    );
  const availablePlatforms = platforms.filter((platform) => subscribeUrlFor(platform));

  return (
    <>
      <Helmet>
        <title>{`${meta.name} Podcast | HCW`}</title>
        <meta
          name="description"
          content={`Expert audio episodes on ${meta.name} architecture, patterns, and enterprise solutions.`}
        />
        <meta property="og:title" content={`${meta.ogName || meta.name} Podcast Series`} />
        <meta
          property="og:description"
          content={`Deep-dive podcast discussions on ${meta.name} architecture and design.`}
        />
      </Helmet>

      <div className="page-shell flex-grow">
        <PageIntro title={`${meta.name} Podcast`} lead={heroBlurb(episodes, meta.name)} />

        <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <div className="min-w-0 space-y-10">
            {loading && !featured && <div className="h-64 rounded-xl bg-low" />}

            {featured && (
              <EpisodePlayer
                key={featured.id}
                episode={featured}
                onPlayingChange={onPlayingChange}
              />
            )}

            {!loading && !featured && (
              <p className="m-0 rounded-xl bg-low p-8 text-ink-2">No episodes available yet.</p>
            )}

            <section>
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <h2 className="type-section-title text-ink">All Episodes</h2>
                {filters.length > 0 && (
                  <FilterChips
                    label="Filter episodes by source"
                    options={filters.map(({ key, label }) => ({ value: key, label }))}
                    value={filter}
                    onChange={selectFilter}
                  />
                )}
              </div>
              {loading && visible.length === 0 && (
                <div className="space-y-2">
                  {[...Array(3)].map((_, i) => (
                    <div key={i} className="h-20 rounded-lg bg-low" />
                  ))}
                </div>
              )}
              <div className="space-y-2">
                {visible.map((ep) => {
                  const isSelected = featured?.id === ep.id;
                  return (
                    <button
                      key={ep.id}
                      type="button"
                      onClick={() => selectEpisode(ep.id)}
                      aria-current={isSelected ? 'true' : undefined}
                      className={`flex w-full items-center gap-4 rounded-lg p-3 text-left transition-colors ${
                        isSelected ? 'bg-soft text-on-soft' : 'text-ink-2 hover:bg-low'
                      }`}
                    >
                      <EpisodeImage image={ep.image} title={ep.title} />
                      <div className="min-w-0 flex-1">
                        <p className="m-0 font-semibold">{ep.title}</p>
                        <p className="m-0 line-clamp-1">{stripHtml(ep.description)}</p>
                        <p className="m-0 mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                          <SourceChip episode={ep} />
                          <span>{formatSeconds(ep.durationSeconds)}</span>
                          {ep.publishedAtString && <span>{ep.publishedAtString}</span>}
                        </p>
                      </div>
                      {isSelected && isPlaying && (
                        <span className="material-symbols-outlined icon-20 shrink-0">
                          graphic_eq
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </section>
          </div>

          <SubscribeSidebar platforms={availablePlatforms} urlFor={subscribeUrlFor} />
        </div>
      </div>
    </>
  );
}
