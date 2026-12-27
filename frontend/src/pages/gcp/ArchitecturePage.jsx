import React from 'react';
import { usePublicData } from '@/hooks/usePublicData';
import { fetchPublicContentList } from '@/lib/publicApi';
import { isProviderDoc, mapDynamicBlueprint } from '@/pages/shared/architecture/blueprintModel';
import DesignGallery from '@/pages/shared/architecture/DesignGallery';
import { staticBlueprints } from './architecture-blueprints';

// This page's fallbacks for a published design that leaves them out.
const DYNAMIC_DEFAULTS = { category: 'Compute', icon: 'hub' };
const CATEGORIES = ['Compute', 'Data', 'Networking', 'AI/ML', 'Security', 'Serverless'];
const META = {
  title: 'GCP Reference Architectures | Hybrid Cloud Works',
  description: 'Explore production-ready reference architectures for Google Cloud Platform',
};

const normalizeCategory = (value) => (CATEGORIES.includes(value) ? value : CATEGORIES[0]);

export default function ArchitecturePage() {
  // Published-only is enforced server-side by the public API.
  const { data: docs } = usePublicData(
    () => fetchPublicContentList({ type: 'architecture', limit: 250 }),
    'architecture:content'
  );
  const published = (docs || [])
    .filter((doc) => isProviderDoc(doc, 'gcp'))
    .map((doc, index) => mapDynamicBlueprint(doc, index, normalizeCategory, DYNAMIC_DEFAULTS));

  return (
    <DesignGallery
      provider="gcp"
      title="Google Cloud reference architectures"
      lead="Designs for Google Cloud, each with its parts, its recovery targets and what it costs to run."
      meta={META}
      designs={[...published, ...staticBlueprints]}
      categories={CATEGORIES}
    />
  );
}
