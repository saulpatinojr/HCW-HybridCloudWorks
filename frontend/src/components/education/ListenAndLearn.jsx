/**
 * Listen & Learn — one study podcast per weighted skill area of a
 * certification's official study guide, plus the videos worth watching next.
 *
 * Renders on certification detail pages for the platforms whose exam guides
 * can be parsed. Everything else gets an honest "coming soon" rather than an
 * empty section, because a heading with nothing under it reads as broken.
 *
 * Only approved episodes ever reach here, and that is enforced on the server:
 * `GET /api/public/listen-and-learn` filters to `status === 'published'` and
 * offers no way to ask for anything else. Upstream relied on a Firestore rule
 * for the same guarantee; the difference is that a rule had to be re-satisfied
 * by every query, and this cannot be forgotten at a call site.
 */
import React, { useState } from 'react';
import { usePublicData } from '@/hooks/usePublicData';
import { fetchPublishedEpisodes, isSupportedPlatform } from '@/lib/listenAndLearn';
import { resolveMediaUrl } from '@/lib/functionsBase';
import { readPlaybackPosition, savePlaybackPosition } from '@/lib/audioEpisodes';
import { safeUrl } from '@/lib/safeUrl';

const formatBytes = (bytes) => (bytes > 0 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : null);

function SectionShell({ children }) {
  return (
    <section className="bg-card border border-border rounded-xl p-6">
      <h2 className="type-section-title text-ink mb-1">Listen &amp; Learn</h2>
      {children}
    </section>
  );
}

/** One episode: player, what it covers, and the videos to watch next. */
function Episode({ episode }) {
  const [showTranscript, setShowTranscript] = useState(false);
  const takeaways = Array.isArray(episode.keyTakeaways) ? episode.keyTakeaways : [];
  const videos = Array.isArray(episode.videos) ? episode.videos : [];
  const transcript = Array.isArray(episode.transcript) ? episode.transcript : [];
  // The same key the hero playlist and the audio page use, so a position
  // remembered in one player is picked up by the others (ADR 0033 §4).
  const positionKey = `listen-and-learn:${episode.setId}/${episode.id}`;
  const remember = (audioEl) =>
    savePlaybackPosition(
      positionKey,
      audioEl.currentTime,
      audioEl.duration || episode.durationSeconds
    );

  return (
    <article className="bg-card border border-border rounded-xl p-4">
      <div className="flex items-start justify-between gap-3 mb-2">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-foreground">{episode.title}</h3>
          <p className="text-ink-2 mt-0.5">{episode.areaName}</p>
        </div>
        {episode.weightLabel && (
          <span
            className="shrink-0 rounded-sm bg-soft px-2 py-0.5 text-sm font-semibold text-on-soft"
            title="Share of the exam this area is worth"
          >
            {episode.weightLabel} of exam
          </span>
        )}
      </div>

      {episode.summary && <p className="text-foreground/70 mb-3">{episode.summary}</p>}

      {episode.audioUrl && (
        // Native audio: keyboard accessible, respects OS media keys and
        // playback-speed preferences, and costs nothing to ship.
        //
        // resolveMediaUrl is not optional. The API stores this as the
        // site-relative `/api/public/media/...` path so a topology change
        // cannot invalidate every episode already generated — which means it
        // resolves against the SPA's own origin unless it is rewritten, and a
        // cross-origin deployment would serve index.html to an <audio> tag.
        <audio
          controls
          preload="none"
          src={resolveMediaUrl(episode.audioUrl)}
          className="w-full h-10 mb-3"
          aria-label={`Listen: ${episode.title}`}
          onLoadedMetadata={(e) => {
            const at = readPlaybackPosition(positionKey);
            if (at > 0 && at < (e.currentTarget.duration || Infinity))
              e.currentTarget.currentTime = at;
          }}
          onPause={(e) => remember(e.currentTarget)}
          onTimeUpdate={(e) => remember(e.currentTarget)}
          onEnded={() => savePlaybackPosition(positionKey, 0)}
        >
          <track kind="captions" />
        </audio>
      )}

      {takeaways.length > 0 && (
        <ul className="space-y-1 mb-3">
          {takeaways.map((point) => (
            <li key={point} className="flex gap-2 text-ink-2">
              <span className={`mt-2 h-1 w-1 rounded-full shrink-0 bg-tone`} />
              {point}
            </li>
          ))}
        </ul>
      )}

      {videos.length > 0 && (
        <div className="mt-3 pt-3 border-t border-border">
          <p className="text-ink-2 mb-2">Watch next</p>
          <div className="space-y-2">
            {videos.map((video) => (
              <a
                key={video.videoId}
                href={safeUrl(video.url)}
                target="_blank"
                rel="noopener noreferrer"
                className={`touch-target flex items-center gap-2 group rounded-lg px-2 py-2 border border-transparent hover:bg-low transition-all`}
              >
                <span
                  className="material-symbols-outlined icon-16 text-ink-2 shrink-0"
                  aria-hidden="true"
                >
                  play_circle
                </span>
                <span className="text-foreground/80 group-hover:text-foreground truncate flex-1">
                  {video.title}
                </span>
                <span className="text-xs text-ink-2 shrink-0">{video.duration}</span>
              </a>
            ))}
          </div>
        </div>
      )}

      {transcript.length > 0 && (
        <div className="mt-3 pt-3 border-t border-border">
          <button
            type="button"
            onClick={() => setShowTranscript((open) => !open)}
            aria-expanded={showTranscript}
            className="touch-target text-xs font-semibold text-ink-2 hover:text-foreground flex items-center gap-1"
          >
            <span className="material-symbols-outlined icon-16" aria-hidden="true">
              {showTranscript ? 'expand_less' : 'expand_more'}
            </span>
            {showTranscript ? 'Hide transcript' : 'Read transcript'}
          </button>
          {showTranscript && (
            <div className="mt-2 space-y-2">
              {transcript.map((turn, i) => (
                <p key={`${turn.speaker}-${i}`} className="text-xs text-foreground/70">
                  <span className="font-semibold text-foreground/90">{turn.speaker}: </span>
                  {turn.text}
                </p>
              ))}
            </div>
          )}
        </div>
      )}
    </article>
  );
}

export default function ListenAndLearn({ platform, examCode, studyGuideUrl }) {
  const supported = isSupportedPlatform(platform);
  const enabled = supported && Boolean(examCode);

  const { data, loading } = usePublicData(
    () => fetchPublishedEpisodes({ platform, examCode }),
    enabled ? `listen-and-learn:${platform}:${examCode}` : ''
  );
  const episodes = data?.episodes || [];

  if (!supported) {
    return (
      <SectionShell>
        <p className="text-foreground/70 mt-2">
          Study podcasts are live for Azure and AWS certifications; other platforms&apos; audio is
          on their podcast page.
        </p>
      </SectionShell>
    );
  }

  // Nothing rendered while loading or empty: a certification with no approved
  // episodes yet has nothing to say, and an empty player list is worse than
  // silence.
  if (loading || episodes.length === 0) return null;

  return (
    <SectionShell>
      <p className="text-foreground/70 mb-4">
        One episode per scored area of the{' '}
        {studyGuideUrl ? (
          <a
            href={studyGuideUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="underline underline-offset-2 hover:text-foreground"
          >
            official study guide
          </a>
        ) : (
          'official study guide'
        )}
        , with the videos worth watching alongside.
      </p>

      <div className="space-y-3">
        {episodes.map((episode) => (
          <Episode key={episode.id} episode={episode} />
        ))}
      </div>

      <p className="text-ink-2 mt-4">
        Audio is AI-generated from the official exam objectives and reviewed before publishing.
        Always check the study guide for the authoritative wording.
        {episodes[0]?.audioBytes ? ` ${formatBytes(episodes[0].audioBytes)} per episode` : ''}
      </p>
    </SectionShell>
  );
}
