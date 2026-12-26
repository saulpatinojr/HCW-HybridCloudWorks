/**
 * "Listen to this article": the small player at the top of an article that has
 * audio (ADR 0056). The server sends `listenAudio` (an address and a length)
 * only for audio the owner put live; without it nothing is drawn.
 *
 * The browser's own controls are used, so speed, volume, keyboard and media
 * keys work as they do everywhere. Nothing is downloaded until someone presses
 * play, and the place a listener stopped at is remembered in their browser.
 */
import React, { useState } from 'react';
import { readPlaybackPosition, savePlaybackPosition } from '@/lib/audioEpisodes';
import { resolveMediaUrl } from '@/lib/functionsBase';

/** The only address the player loads: this site's own article audio. */
const OWN_AUDIO = /^\/api\/public\/article-audio\/[^/]+\/\d{14}[0-9a-f]{6}$/;

/** "6 min", or '' when the length is not known. */
export function lengthLabel(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return '';
  return `${Math.max(1, Math.round(seconds / 60))} min`;
}

function resume(audio, key) {
  const at = readPlaybackPosition(key);
  if (at > 0 && at < (audio.duration || Infinity)) audio.currentTime = at;
}

export default function ListenToArticle({ audio }) {
  const [failedUrl, setFailedUrl] = useState(null);
  const url = typeof audio?.url === 'string' && OWN_AUDIO.test(audio.url) ? audio.url : null;
  if (!url) return null;
  // The address changes with every new recording, so an old place is never used for a new one.
  const key = `article:${url.split('/').pop()}`;
  const length = lengthLabel(audio.durationSeconds);
  const remember = ({ currentTarget }) =>
    savePlaybackPosition(key, currentTarget.currentTime, currentTarget.duration);

  return (
    <section
      aria-label="Listen to this article"
      className="mb-8 rounded-xl border border-border bg-card p-4"
      data-testid="listen-to-article"
    >
      <p className="mb-2 text-sm font-semibold text-foreground">
        Listen to this article{length ? ` · ${length}` : ''}
      </p>
      {failedUrl === url ? (
        <p role="status" className="mb-0 text-sm text-foreground">
          The audio is not available right now.
        </p>
      ) : (
        // The article below is the text of what is said.
        // eslint-disable-next-line jsx-a11y/media-has-caption
        <audio
          controls
          preload="none"
          src={resolveMediaUrl(url)}
          className="h-10 w-full"
          aria-label="Article audio"
          onLoadedMetadata={(event) => resume(event.currentTarget, key)}
          onTimeUpdate={remember}
          onPause={remember}
          onEnded={() => savePlaybackPosition(key, 0)}
          onError={() => setFailedUrl(url)}
        />
      )}
      <p className="mb-0 mt-2 text-xs text-muted-foreground">This audio is made with AI.</p>
    </section>
  );
}
