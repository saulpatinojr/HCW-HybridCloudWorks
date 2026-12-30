/**
 * The parts the provider hubs share (AWS, Azure, Google Cloud, FinOps,
 * VMware, Ansible, Terraform, GitHub). Each hub keeps only its own words
 * (the card lists) and passes them in here. How a card looks on each hub is
 * in styles/hubs.css: one list of designs is a console of widgets on AWS, a
 * repository list on GitHub and a row of modules on Terraform.
 */
import React from 'react';
import { Link } from 'react-router';
import { linkHasContent } from '@/data/sectionContent';
import { routes } from '@/lib/routeFactory';
import EpisodeCover from '@/components/podcast/EpisodeCover';
import useAudioEpisodes from '@/hooks/useAudioEpisodes';
import { useToday } from '@/lib/certStatus';
import { cn } from '@/lib/utils';
import { frameworkGuides, pathStops } from './hubFigures';

/** A card is a link when it opens something, and plain otherwise. */
function HubCard({ to, className, children }) {
  // Plain too when `to` is a section with nothing published yet.
  if (!to || !linkHasContent(to))
    return <div className={cn('hub-card', className)}>{children}</div>;
  return (
    <Link to={to} className={cn('hub-card', className)}>
      {children}
    </Link>
  );
}

/**
 * Reference designs, modules or code collections. A card's own `to` wins;
 * otherwise every card opens `to`. `block` is the line of code a Terraform
 * card opens with.
 */
export function DesignCards({ cards, to, columns = 2 }) {
  return (
    <div className="hub-cards hub-cards-designs" data-columns={columns}>
      {cards.map((card) => (
        <HubCard key={card.title} to={card.to ?? to} className="hub-card-designs">
          {card.block && <code className="hub-card-block font-mono">{card.block}</code>}
          <h3 className="type-card-title">{card.title}</h3>
          <p>{card.text}</p>
          {card.tags && <span className="hub-card-parts">{card.tags.join(', ')}</span>}
        </HubCard>
      ))}
    </div>
  );
}

/** Three cards of guidance: frameworks, practices, or the ways on to a hub's other pages. */
export function GuideCards({ guides, columns = 3 }) {
  return (
    <div className="hub-cards hub-cards-guide" data-columns={columns}>
      {guides.map((guide) => (
        <HubCard key={guide.name} to={guide.to} className="hub-card-guide">
          <h3 className="type-card-title">{guide.name}</h3>
          <p>{guide.description}</p>
        </HubCard>
      ))}
    </div>
  );
}

/** The latest three episodes for a provider, each opening its audio page. */
export function EpisodeList({ provider }) {
  // Both audio sources, newest first (#349); the card shows the latest three.
  const { episodes, loading, error } = useAudioEpisodes(provider);
  if (!episodes || episodes.length === 0) {
    // "No episodes" is said only once the list has been read and is empty.
    // While it loads (which is also what the page built ahead of time holds,
    // and so what a search engine reads) or when it could not be read, the
    // card says that instead: it once told crawlers a hub with episodes had none.
    let state = 'No episodes available yet.';
    if (loading) state = 'Loading the latest episodes…';
    else if (error) state = 'The episode list could not be loaded just now.';
    return <p className="rounded-xl border bg-card px-6 py-8 text-ink-2">{state}</p>;
  }
  return (
    <div className="hub-cards" data-columns="3">
      {episodes.slice(0, 3).map((episode) => {
        const minutes = episode.durationSeconds ? Math.floor(episode.durationSeconds / 60) : null;
        const facts = [episode.publishedAtString, minutes ? `${minutes} min` : null];
        return (
          <HubCard key={episode.id} to={routes.audio(provider)}>
            <div className="flex items-start gap-4">
              <span className="block size-20 shrink-0 overflow-hidden rounded-md">
                <EpisodeCover episode={episode} provider={provider} />
              </span>
              <div className="min-w-0">
                <h3 className="type-card-title line-clamp-3">{episode.title}</h3>
                <span className="mt-1 block text-sm">{facts.filter(Boolean).join(', ')}</span>
              </div>
            </div>
          </HubCard>
        );
      })}
    </div>
  );
}

/**
 * Certifications as a path, in the order they are taken. A hub names the
 * stops by their catalogue ids and nothing else: the code, title, level,
 * preparation time, topics and status of each are read from the provider's
 * catalogue, so a hub cannot show an exam the catalogue does not have, or a
 * status the catalogue's dates have moved past. `linkFor(stop)` says where a
 * stop opens.
 */
export function CertPath({ catalogue, ids, linkFor }) {
  const today = useToday(catalogue.DATA_AS_OF);
  return (
    <ol className="hub-path">
      {pathStops(catalogue.certifications, ids, today).map((stop) => (
        <li key={stop.code}>
          <Link to={linkFor(stop)}>
            <h3 className="type-card-title">{stop.title}</h3>
            <p>
              {[stop.code, stop.level, stop.prepTime, stop.statusWord].filter(Boolean).join(', ')}
            </p>
            <p className="text-sm">{stop.topics.join(', ')}</p>
          </Link>
        </li>
      ))}
    </ol>
  );
}

/*
 * Section builders: the sections several landing pages share, ready to put in
 * ProviderLandingTemplate's `sections` list. Each returns the same object a
 * page would otherwise write out by hand.
 */

/**
 * A provider's own reference designs as cards, from its
 * `architecture-blueprints.js`, each opening its design.
 */
export function blueprintDesigns(provider, blueprints) {
  return blueprints.map((blueprint) => ({
    title: blueprint.title,
    text: blueprint.description,
    tags: [blueprint.category],
    to: `${routes.architectureDesigns(provider)}/${blueprint.slug}`,
  }));
}

/** The designs; a card with no address of its own opens the provider's designs page. */
export function designsSection(provider, title, cards, { action = 'All designs', columns } = {}) {
  const to = routes.architectureDesigns(provider);
  return {
    title,
    action: { label: action, to },
    content: <DesignCards cards={cards} to={to} columns={columns} />,
  };
}

/**
 * The frameworks behind the designs: the provider's own framework, from the
 * pillar list, then the hub's `others`, which are described in words and
 * carry no count. The link to the provider's frameworks page is drawn only
 * when that page has something published: ProviderLandingTemplate leaves out
 * any section's link to an empty page, so it is not decided here as well.
 */
export function frameworksSection(provider, others = []) {
  return {
    title: 'Frameworks',
    action: { label: 'All frameworks', to: routes.frameworks(provider) },
    content: <GuideCards guides={[...frameworkGuides(provider), ...others]} />,
  };
}

/** The latest episodes. */
export function episodesSection(provider, title) {
  return {
    title,
    action: { label: 'All episodes', to: routes.audio(provider) },
    content: <EpisodeList provider={provider} />,
  };
}

/**
 * The certification path. A stop opens the provider's certifications page
 * unless the hub gives a `linkFor` of its own.
 */
export function certTracksSection(provider, { catalogue, ids, linkFor }) {
  const to = routes.education(provider);
  return {
    title: 'Certification path',
    action: { label: 'All certifications', to },
    content: <CertPath catalogue={catalogue} ids={ids} linkFor={linkFor ?? (() => to)} />,
  };
}

/** The most-used links. */
export function quickLinksSection(guides) {
  return {
    title: 'Most used resources',
    content: <GuideCards guides={guides} columns={2} />,
  };
}
