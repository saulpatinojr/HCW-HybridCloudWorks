import React from 'react';
import { routes } from '@/lib/routeFactory';
import GcpArt from '@/components/landing/art/GcpArt';
import ProviderLandingTemplate from '@/components/shared/ProviderLandingTemplate';
import {
  blueprintDesigns,
  certTracksSection,
  designsSection,
  episodesSection,
  frameworksSection,
} from '@/pages/shared/landing/LandingSections';
import { useHubStats } from '@/pages/shared/landing/hubFigures';
import * as catalogue from '@/data/gcp/certifications';
import { staticBlueprints } from './architecture-blueprints';

const DESIGNS = blueprintDesigns('gcp', staticBlueprints);

/** The stops of the certification path, by their ids in the Google Cloud catalogue. */
export const CERT_PATH = ['ace', 'pca', 'pde'];

export default function GCPLandingPage() {
  const stats = useHubStats({ provider: 'gcp', blueprints: staticBlueprints, catalogue });
  return (
    <ProviderLandingTemplate
      provider="gcp"
      hero={{
        title: 'Architecture intelligence for Google Cloud',
        description:
          "Unlock Google Cloud's data and AI capabilities with production-ready architectures for streaming analytics, enterprise GKE deployments, and machine learning pipelines — from Pub/Sub ingestion to BigQuery warehousing.",
        art: <GcpArt />,
        cta: { label: 'Explore Architectures', to: routes.architectureDesigns('gcp') },
        stats,
      }}
      sections={[
        designsSection('gcp', 'Google Cloud reference architectures', DESIGNS, { columns: 3 }),
        frameworksSection('gcp'),
        episodesSection('gcp', 'Google Cloud podcasts'),
        certTracksSection('gcp', { catalogue, ids: CERT_PATH }),
      ]}
    />
  );
}
