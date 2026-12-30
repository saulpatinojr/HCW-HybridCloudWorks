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

/* A framework the pillar list does not cover, in words only: no count is typed here. */
const OTHER_FRAMEWORKS = [
  {
    name: 'Google Cloud Adoption Framework',
    description: "Assess and improve your organization's cloud maturity.",
  },
];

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
          "Unlock Google Cloud's data and AI capabilities with production-ready architectures for BigQuery data lakes, Cloud Run microservices, and machine learning pipelines.",
        art: <GcpArt />,
        cta: { label: 'Explore Architectures', to: routes.architectureDesigns('gcp') },
        stats,
      }}
      sections={[
        designsSection('gcp', 'Google Cloud reference architectures', DESIGNS, { columns: 3 }),
        frameworksSection('gcp', OTHER_FRAMEWORKS),
        episodesSection('gcp', 'Google Cloud podcasts'),
        certTracksSection('gcp', { catalogue, ids: CERT_PATH }),
      ]}
    />
  );
}
