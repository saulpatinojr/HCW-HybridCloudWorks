import React from 'react';
import PublishedDesignGallery from '@/pages/shared/architecture/PublishedDesignGallery';
import { staticBlueprints } from './architecture-blueprints';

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

export default function ArchitecturePage() {
  return (
    <PublishedDesignGallery
      provider="finops"
      title="FinOps reference architectures"
      lead="Designs for seeing, sharing and lowering what the cloud costs, on one provider or several."
      meta={META}
      categories={CATEGORIES}
      icon="trending_down"
      designs={staticBlueprints}
    />
  );
}
