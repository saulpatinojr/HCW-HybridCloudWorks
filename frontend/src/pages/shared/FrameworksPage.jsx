/**
 * The framework explorer for a provider: pick a framework, pick one or two of
 * its concepts, and read their guidance and the architecture recommendation.
 * This file only arranges the sections in ./frameworks; the selection rules
 * are in ./frameworks/useFrameworkSelection.js.
 */
import React from 'react';
import { Helmet } from 'react-helmet-async';
import { useNavigate } from 'react-router';
import { Button } from '@/components/ui/button';
import FilterChips from '@/components/shared/FilterChips';
import NoIndex from '@/components/shared/NoIndex';
import PageIntro from '@/components/shared/PageIntro';
import { useFrameworkData } from '@/hooks/useFrameworkData';
import { useFrameworkSelection } from './frameworks/useFrameworkSelection';
import {
  ConceptCards,
  FrameworkMap,
  NoticeCard,
  RecommendationCard,
} from './frameworks/FrameworkSections';

const PROVIDER_META = {
  aws: { label: 'AWS' },
  azure: { label: 'Azure' },
  gcp: { label: 'GCP' },
  finops: { label: 'FinOps' },
};

export default function FrameworksPage({ provider = 'aws' }) {
  const navigate = useNavigate();
  const providerKey = String(provider || '').toLowerCase();
  const providerLabel = PROVIDER_META[providerKey]?.label || providerKey.toUpperCase();
  const { frameworks, loading, error } = useFrameworkData(providerKey);
  const {
    activeFramework,
    setActiveFrameworkId,
    selectedConceptIds,
    selectedConcepts,
    toggleConcept,
    architectureRecommendation,
  } = useFrameworkSelection(frameworks);
  const none = frameworks.length === 0;
  // Read, and nothing there. Not while loading (the page as built ahead of
  // time is the loading state), and not after a failed read, when nobody
  // knows whether there are frameworks.
  const noneAtAll = !loading && !error && none;

  return (
    <>
      <Helmet>
        <title>{`${providerLabel} Frameworks | Hybrid Cloud Works`}</title>
        <meta
          name="description"
          content={`${providerLabel} framework explorer: compare framework concepts, implementation guidance and architecture recommendations.`}
        />
      </Helmet>
      {/* An empty list is not worth finding in a search. */}
      {noneAtAll && <NoIndex />}

      <div className="page-shell flex-grow page-sections">
        <PageIntro
          className="mb-0 md:mb-0"
          title={`${providerLabel} Frameworks`}
          lead="Select one or two framework concepts to compare implementation guidance and architecture recommendations."
          aside={
            activeFramework?.slug && (
              <Button
                onClick={() => navigate(`/${providerKey}/frameworks/${activeFramework.slug}`)}
              >
                View full framework
              </Button>
            )
          }
        >
          {frameworks.length > 0 && (
            <FilterChips
              className="mt-6"
              label="Framework"
              options={frameworks.map(({ id, title }) => ({ value: id, label: title }))}
              value={activeFramework?.id}
              onChange={setActiveFrameworkId}
            />
          )}
        </PageIntro>

        {loading && none && <NoticeCard>Loading frameworks...</NoticeCard>}

        {noneAtAll && (
          <NoticeCard>I have not published {providerLabel} frameworks here yet.</NoticeCard>
        )}

        {!loading && none && error && (
          <NoticeCard>The frameworks could not be loaded. Please try again shortly.</NoticeCard>
        )}

        {activeFramework && (
          <>
            <FrameworkMap
              framework={activeFramework}
              selectedConceptIds={selectedConceptIds}
              onToggle={toggleConcept}
            />

            <section className="space-y-4">
              <ConceptCards concepts={selectedConcepts} />

              <RecommendationCard
                recommendation={architectureRecommendation}
                officialSources={activeFramework.officialSources}
              />
            </section>
          </>
        )}
      </div>
    </>
  );
}
