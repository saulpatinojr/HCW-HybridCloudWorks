import React from 'react';
import PublishedDesignGallery from '@/pages/shared/architecture/PublishedDesignGallery';
import { staticBlueprints } from './architecture-blueprints';

const CATEGORIES = ['Compute', 'Data', 'Networking', 'AI/ML', 'Security', 'Serverless'];
const META = {
  title: 'GCP Reference Architectures | Hybrid Cloud Works',
  description: 'Explore production-ready reference architectures for Google Cloud Platform',
};

export default function ArchitecturePage() {
  return (
    <PublishedDesignGallery
      provider="gcp"
      title="Google Cloud reference architectures"
      lead="Designs for Google Cloud, each with its parts, its recovery targets and what it costs to run."
      meta={META}
      categories={CATEGORIES}
      icon="hub"
      designs={staticBlueprints}
    />
  );
}
