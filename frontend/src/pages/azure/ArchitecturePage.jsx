import React from 'react';
import { usePublicData } from '@/hooks/usePublicData';
import { fetchPublicContentList } from '@/lib/publicApi';
import { isProviderDoc, toBlueprint } from '@/pages/shared/architecture/blueprintModel';
import DesignGallery from '@/pages/shared/architecture/DesignGallery';
import { staticBlueprints } from './architecture-blueprints';

const META = {
  title: 'Azure Architecture Designs | Hybrid Cloud Works',
  description: 'Explore curated Azure architectural patterns and reference designs.',
};

export default function ArchitecturePage() {
  // Published-only is enforced server-side by the public API.
  const { data: contentDocs, loading: contentLoading } = usePublicData(
    () => fetchPublicContentList({ type: 'architecture', limit: 250 }),
    'architecture:content'
  );
  const current = (contentDocs || []).filter((doc) => isProviderDoc(doc, 'azure')).map(toBlueprint);

  // The older collection is read only when the current one has nothing for this page.
  const { data: legacyDocs } = usePublicData(
    () => fetchPublicContentList({ type: 'architecture', limit: 250, source: 'blogs' }),
    !contentLoading && current.length === 0 ? 'architecture:legacy' : ''
  );
  const published =
    current.length > 0
      ? current
      : (legacyDocs || []).filter((doc) => isProviderDoc(doc, 'azure')).map(toBlueprint);

  return (
    <DesignGallery
      provider="azure"
      title="Azure architecture designs"
      lead="Designs for Azure you can read and build from, each drawn as a plan, with its recovery targets and its cost."
      meta={META}
      designs={[...published, ...staticBlueprints]}
    />
  );
}
