import React from 'react';
import PublishedDesignGallery from '@/pages/shared/architecture/PublishedDesignGallery';
import { staticBlueprints } from './architecture-blueprints';

export default function ArchitecturePage() {
  return <PublishedDesignGallery provider="finops" designs={staticBlueprints} />;
}
