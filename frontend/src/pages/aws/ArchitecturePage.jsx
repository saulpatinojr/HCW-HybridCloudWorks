import React from 'react';
import { useParams } from 'react-router';
import { usePublicData } from '@/hooks/usePublicData';
import { fetchPublicContentList } from '@/lib/publicApi';
import { isProviderDoc, toBlueprint } from '@/pages/shared/architecture/blueprintModel';
import DesignGallery from '@/pages/shared/architecture/DesignGallery';
import { staticBlueprints } from './architecture-blueprints';

const META = {
  title: 'AWS Architecture Designs | Hybrid Cloud Works',
  description: 'Explore curated AWS architectural patterns and reference designs.',
};

export default function ArchitecturePage() {
  const { provider = 'aws' } = useParams();
  // Published-only is enforced server-side by the public API.
  const { data: contentDocs, loading: contentLoading } = usePublicData(
    () => fetchPublicContentList({ type: 'architecture', limit: 250 }),
    'architecture:content'
  );
  const current = (contentDocs || [])
    .filter((doc) => isProviderDoc(doc, provider))
    .map(toBlueprint);

  // The older collection is read only when the current one has nothing for this page.
  const { data: legacyDocs } = usePublicData(
    () => fetchPublicContentList({ type: 'architecture', limit: 250, source: 'blogs' }),
    !contentLoading && current.length === 0 ? 'architecture:legacy' : ''
  );
  const published =
    current.length > 0
      ? current
      : (legacyDocs || []).filter((doc) => isProviderDoc(doc, provider)).map(toBlueprint);

  return (
    <DesignGallery
      provider={provider}
      title="AWS architecture designs"
      lead="Designs for AWS you can read and build from, from serverless event handling to global failover."
      meta={META}
      designs={[...published, ...staticBlueprints]}
    />
  );
}
