import React from 'react';
import { useParams } from 'react-router';
import { usePublicData } from '@/hooks/usePublicData';
import { fetchPublicContentList } from '@/lib/publicApi';
import { providerBlueprints } from '@/pages/shared/architecture/blueprintModel';
import DesignGallery from '@/pages/shared/architecture/DesignGallery';
import { staticBlueprints } from './architecture-blueprints';

const META = {
  title: 'AWS Architecture Designs | Hybrid Cloud Works',
  description: 'Explore curated AWS architectural patterns and reference designs.',
};

export default function ArchitecturePage() {
  const { provider = 'aws' } = useParams();
  // Published-only is enforced server-side by the public API.
  const { data: docs } = usePublicData(
    () => fetchPublicContentList({ type: 'architecture', limit: 250 }),
    'architecture:content'
  );

  return (
    <DesignGallery
      provider={provider}
      title="AWS architecture designs"
      lead="Designs for AWS you can read and build from, from serverless event handling to global failover."
      meta={META}
      designs={[...providerBlueprints(docs, provider), ...staticBlueprints]}
    />
  );
}
