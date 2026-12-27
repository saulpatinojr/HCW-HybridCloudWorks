import React from 'react';
import ArticleCover from '@/components/shared/ArticleCover';
import { coverTopic } from '@/lib/coverTopic';

/**
 * An episode's own cover, or a drawn one in the provider's colours. A study
 * episode has none of its own; its drawing shows its subject, or sound when
 * its title names none. The title stands beside it, so it is not said twice.
 */
export default function EpisodeCover({ episode, provider }) {
  const topic = coverTopic(episode.title);
  return (
    <ArticleCover
      title={episode.title}
      src={episode.image}
      provider={provider}
      topic={topic === 'architecture' ? 'podcast' : topic}
      loading="lazy"
      decoding="async"
    />
  );
}
