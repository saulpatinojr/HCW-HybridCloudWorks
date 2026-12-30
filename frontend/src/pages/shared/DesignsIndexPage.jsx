/**
 * /designs: every design on the site, across providers, by provider, and
 * by kind within one provider. Each card opens the design's own page under its provider.
 *
 * The page is built ahead of time with the designs kept in the repository,
 * so it is never empty while the published ones are being read. When that
 * read fails the page says so and keeps showing the rest.
 *
 * NO `<main>` HERE: the site's layout already wraps every page in one.
 */
import React, { useState } from 'react';
import { Helmet } from 'react-helmet-async';
import FilterChips from '@/components/shared/FilterChips';
import MoreLink from '@/components/shared/MoreLink';
import PageIntro from '@/components/shared/PageIntro';
import PageSection from '@/components/shared/PageSection';
import { designDiagram } from '@/data/designDiagrams';
import { linkHasContent } from '@/data/sectionContent';
import { routes, staticRoutes } from '@/lib/routeFactory';
import { DesignCard } from './architecture/DesignGallery';
import { allDesigns, categoriesOf, designsByProvider } from './designs/designIndex';
import { usePublishedDesigns } from './designs/usePublishedDesigns';

const SITE = 'https://hybridcloudworks.com';

/*
 * WORDS FOR THE OWNER TO REVIEW. The page's name is the menu's. The rest are
 * the shortest neutral wording, kept here so they can be replaced in one
 * place.
 */
export const DESIGNS_WORDS = Object.freeze({
  title: 'Designs',
  metaTitle: 'Designs | Hybrid Cloud Works',
  metaDescription: 'Every design on Hybrid Cloud Works, by provider.',
  allProviders: 'All providers',
  providerFilter: 'Provider',
  // The same words the provider designs pages use for this filter.
  kindFilter: 'Kind of design',
  allKinds: 'All',
  notRead: 'The published designs could not be loaded. Please try again shortly.',
  none: 'Nothing has been published yet.',
});

const ALL = 'all';

const linkFor = (design) =>
  design.slug ? `${routes.architectureDesigns(design.provider)}/${design.slug}` : null;
const diagramFor = (design) => (design.slug ? designDiagram(design.provider, design.slug) : null);

/** One provider's designs under its name, with the way on to its own designs page. */
function ProviderDesigns({ group }) {
  const page = routes.architectureDesigns(group.provider);
  return (
    <PageSection
      title={group.label}
      className="mb-12"
      // No link to a designs page that would show nothing: data/sectionContent.js.
      actions={linkHasContent(page) && <MoreLink to={page}>{group.label} designs</MoreLink>}
    >
      <div className="hub-cards hub-cards-designs" data-columns="3">
        {group.designs.map((design, place) => (
          <DesignCard
            // A design with no address has only its title to go by, and two
            // may share one, so its place is part of the key.
            key={`${design.slug || design.title}/${place}`}
            design={design}
            diagram={diagramFor(design)}
            to={linkFor(design)}
          />
        ))}
      </div>
    </PageSection>
  );
}

/** The two rows of choices: which provider, then which kind of that provider's designs. */
function DesignFilters({ groups, provider, onProvider, kinds, kind, onKind }) {
  return (
    <div className="mb-10 flex flex-col gap-4">
      {groups.length > 1 && (
        <FilterChips
          label={DESIGNS_WORDS.providerFilter}
          options={[
            { value: ALL, label: DESIGNS_WORDS.allProviders },
            ...groups.map((group) => ({ value: group.provider, label: group.label })),
          ]}
          value={provider}
          onChange={onProvider}
        />
      )}
      {kinds.length > 1 && (
        <FilterChips
          label={DESIGNS_WORDS.kindFilter}
          options={[{ value: ALL, label: DESIGNS_WORDS.allKinds }, ...kinds]}
          value={kind}
          onChange={onKind}
        />
      )}
    </div>
  );
}

export default function DesignsIndexPage() {
  const [provider, setProvider] = useState(ALL);
  const [kind, setKind] = useState(ALL);
  const { current, older, failed } = usePublishedDesigns();

  const groups = designsByProvider(allDesigns({ current, older }));
  const inProvider = groups.filter((group) => provider === ALL || group.provider === provider);
  // The kinds are offered once one provider is chosen. Across every provider
  // they are more than twenty, which on a phone is a screen of buttons before
  // the first design.
  const kinds = provider === ALL ? [] : categoriesOf(inProvider.flatMap((group) => group.designs));
  const shown = inProvider
    .map((group) => ({
      ...group,
      designs: group.designs.filter((design) => kind === ALL || design.category === kind),
    }))
    .filter((group) => group.designs.length > 0);

  // A kind belongs to the providers that have it, so choosing another
  // provider starts again from every kind.
  const chooseProvider = (next) => {
    setProvider(next);
    setKind(ALL);
  };

  return (
    <div className="page-shell flex-grow">
      <Helmet>
        <title>{DESIGNS_WORDS.metaTitle}</title>
        <meta name="description" content={DESIGNS_WORDS.metaDescription} />
        <link rel="canonical" href={`${SITE}${staticRoutes.designs}`} />
        <meta property="og:title" content={DESIGNS_WORDS.metaTitle} />
        <meta property="og:description" content={DESIGNS_WORDS.metaDescription} />
      </Helmet>
      <PageIntro title={DESIGNS_WORDS.title} />
      {failed && (
        <p
          role="status"
          className="mb-8 rounded-xl bg-low px-6 py-4 text-ink"
          data-testid="designs-not-read"
        >
          {DESIGNS_WORDS.notRead}
        </p>
      )}
      <DesignFilters
        groups={groups}
        provider={provider}
        onProvider={chooseProvider}
        kinds={kinds}
        kind={kind}
        onKind={setKind}
      />
      {shown.length === 0 && (
        <p className="rounded-xl bg-low px-6 py-12 text-ink" data-testid="no-designs">
          {DESIGNS_WORDS.none}
        </p>
      )}
      {shown.map((group) => (
        <ProviderDesigns key={group.provider} group={group} />
      ))}
    </div>
  );
}
