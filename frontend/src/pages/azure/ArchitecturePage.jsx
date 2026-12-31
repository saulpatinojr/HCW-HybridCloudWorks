import React from 'react';
import { usePublicData } from '@/hooks/usePublicData';
import { fetchPublicContentList } from '@/lib/publicApi';
import { providerBlueprints } from '@/pages/shared/architecture/blueprintModel';
import DesignGallery from '@/pages/shared/architecture/DesignGallery';
import { staticBlueprints } from './architecture-blueprints';

const META = {
  title: 'Azure Architecture Designs | Hybrid Cloud Works',
  description: 'Explore curated Azure architectural patterns and reference designs.',
};

export default function ArchitecturePage() {
  // Published-only is enforced server-side by the public API.
  const { data: docs } = usePublicData(
    () => fetchPublicContentList({ type: 'architecture', limit: 250 }),
    'architecture:content'
  );

  return (
    <DesignGallery
      provider="azure"
      title="Azure architecture designs"
      lead="Designs for Azure you can read and build from, each with its diagram and the way it works, step by step."
      meta={META}
      designs={[...providerBlueprints(docs, 'azure'), ...staticBlueprints]}
    />
  );
}
