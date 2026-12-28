/**
 * One speaking engagement on the Speaking page (ADR 0033, Spotlight slice):
 * its picture, name, date and place, what it was about, and its links. Reads a
 * `sessionView` (sessionView.js).
 */
import React, { useState } from 'react';
import CoverArt from '@/components/shared/CoverArt';
import MediaImage from '@/components/shared/MediaImage';
import { normalizePublicImageUrl, pickPublicImageUrl } from '@/lib/blogUtils';
import { coverTopic } from '@/lib/coverTopic';

const LINK =
  'inline-flex min-h-11 items-center font-semibold text-link underline decoration-1 underline-offset-4';

/** What a talk's drawing shows: the subject in its name, or a talk itself. */
function talkTopic(name) {
  const topic = coverTopic(name);
  return topic === 'architecture' ? 'talk' : topic;
}

/**
 * The stored picture, which opens larger when pressed. A talk may name two, and
 * when one does not load (another site's picture may be blocked or gone) the
 * other is tried. A drawing stands in when neither is left.
 */
function CardImage({ view, onOpen }) {
  const [failed, setFailed] = useState([]);
  const src = pickPublicImageUrl(
    ...[view.imageUrl, view.imageFallback].filter(
      (url) => !failed.includes(normalizePublicImageUrl(url))
    )
  );
  const box = 'block size-24 shrink-0 overflow-hidden rounded-lg';
  if (!src) {
    return (
      <span className={box}>
        <CoverArt topic={talkTopic(view.name)} seed={view.key} place={view.place} />
      </span>
    );
  }
  return (
    <button
      type="button"
      className={`${box} cursor-pointer bg-mid`}
      onClick={() => onOpen(src)}
      aria-label={`View image for ${view.name}`}
    >
      <MediaImage
        key={src}
        src={src}
        loading="lazy"
        decoding="async"
        className="h-full w-full object-cover"
        onError={() => setFailed([...failed, src])}
      />
    </button>
  );
}

/** The description, three lines of it until the rest is asked for. */
function CardBody({ view, isExpanded, onToggle }) {
  const { description } = view;
  if (!description) return null;
  const long = description.length > 140;
  return (
    <div className="mt-4">
      <p className={`m-0 text-ink-2 ${isExpanded || !long ? '' : 'line-clamp-3'}`}>{description}</p>
      {long && (
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={isExpanded}
          aria-label={`${isExpanded ? 'Show less' : 'Read more'} about ${view.name}`}
          className={`${LINK} cursor-pointer`}
        >
          {isExpanded ? 'Show less' : 'Read more'}
        </button>
      )}
    </div>
  );
}

/** The day and the place, which opens a map when it is one. */
function DayAndPlace({ view }) {
  const { location, locationLink, date, dateLabel } = view;
  return (
    <p className="mt-2 mb-0 text-sm text-ink-2">
      {date && <span className="block">{dateLabel}</span>}
      {locationLink ? (
        <a
          href={locationLink}
          target="_blank"
          rel="noopener noreferrer"
          className="underline decoration-1 underline-offset-4 hover:text-ink"
        >
          {location}
        </a>
      ) : (
        <span>{location || 'Virtual'}</span>
      )}
    </p>
  );
}

export default function SessionCard({ view, isExpanded, onToggle, onImage }) {
  return (
    <article className="flex h-full flex-col rounded-xl border bg-card p-6">
      <div className="flex gap-4">
        <CardImage view={view} onOpen={onImage} />
        <div className="min-w-0">
          <h4 className="type-card-title m-0 line-clamp-3 text-ink">{view.name}</h4>
          <DayAndPlace view={view} />
        </div>
      </div>
      <CardBody view={view} isExpanded={isExpanded} onToggle={onToggle} />
      {(view.eventUrl || view.presentationUrl) && (
        <div className="mt-auto flex flex-wrap gap-x-6 pt-2">
          {view.eventUrl && (
            <a href={view.eventUrl} target="_blank" rel="noopener noreferrer" className={LINK}>
              Event page
            </a>
          )}
          {view.presentationUrl && (
            <a
              href={view.presentationUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={LINK}
            >
              Presentation
            </a>
          )}
        </div>
      )}
    </article>
  );
}
