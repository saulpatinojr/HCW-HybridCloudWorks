import React from 'react';
import { usePublicData } from '@/hooks/usePublicData';
import { fetchPublicContentList } from '@/lib/publicApi';
import { isProviderDoc, mapDynamicBlueprint } from '@/pages/shared/architecture/blueprintModel';
import DesignGallery from '@/pages/shared/architecture/DesignGallery';
import { staticBlueprints } from './architecture-blueprints';

// This page's fallbacks for a published design that leaves them out.
const DYNAMIC_DEFAULTS = { category: 'Cost Analysis', icon: 'trending_down' };
const CATEGORIES = [
  'Cost Analysis',
  'Reporting',
  'Billing',
  'Automation',
  'Governance',
  'Optimization',
];
const META = {
  title: 'FinOps Reference Architectures | Hybrid Cloud Works',
  description: 'Explore production-ready FinOps and cost optimization architectures',
};

const normalizeCategory = (value) => (CATEGORIES.includes(value) ? value : CATEGORIES[0]);

export default function ArchitecturePage() {
  // Published-only is enforced server-side by the public API.
  const { data: docs } = usePublicData(
    () => fetchPublicContentList({ type: 'architecture', limit: 250 }),
    'architecture:content'
  );
  const published = (docs || [])
    .filter((doc) => isProviderDoc(doc, 'finops'))
    .map((doc, index) => mapDynamicBlueprint(doc, index, normalizeCategory, DYNAMIC_DEFAULTS));

  return (
    <DesignGallery
      provider="finops"
      title="FinOps reference architectures"
      lead="Designs for seeing, sharing and lowering what the cloud costs, on one provider or several."
      meta={META}
      designs={[...published, ...staticBlueprints]}
      categories={CATEGORIES}
    />
  );
}
