import React from 'react';
import { routes } from '@/lib/routeFactory';
import AwsArt from '@/components/landing/art/AwsArt';
import ProviderLandingTemplate from '@/components/shared/ProviderLandingTemplate';
import {
  blueprintDesigns,
  certTracksSection,
  designsSection,
  episodesSection,
  frameworksSection,
} from '@/pages/shared/landing/LandingSections';
import { useHubStats } from '@/pages/shared/landing/hubFigures';
import * as catalogue from '@/data/aws/certifications';
import { staticBlueprints } from './architecture-blueprints';

const DESIGNS = blueprintDesigns('aws', staticBlueprints);

/* Frameworks the pillar list does not cover, in words only: no count is typed here. */
const OTHER_FRAMEWORKS = [
  {
    name: 'AWS Cloud Adoption Framework',
    description: 'Guidance for accelerating cloud adoption.',
  },
  {
    name: 'AWS Landing Zone Accelerator',
    description:
      'Automated, multi-account AWS environment setup with security and governance guardrails built in.',
  },
];

/** The stops of the certification path, by their ids in the AWS catalogue. */
export const CERT_PATH = ['clf-c02', 'saa-c03', 'sap-c03', 'scs-c03'];

export default function AWSLandingPage() {
  const stats = useHubStats({ provider: 'aws', blueprints: staticBlueprints, catalogue });
  return (
    <ProviderLandingTemplate
      provider="aws"
      hero={{
        title: 'Architecture intelligence for AWS',
        description:
          'Master AWS with proven patterns for global load balancing, serverless architectures, and event-driven microservices — reference implementations that combine AWS best practices with real-world operational insight.',
        art: <AwsArt />,
        cta: { label: 'Explore Architectures', to: routes.architectureDesigns('aws') },
        stats,
      }}
      sections={[
        designsSection('aws', 'AWS reference architectures', DESIGNS, { columns: 3 }),
        frameworksSection('aws', OTHER_FRAMEWORKS),
        episodesSection('aws', 'AWS podcasts'),
        certTracksSection('aws', {
          catalogue,
          ids: CERT_PATH,
          linkFor: (stop) => `/aws/education/${stop.slug}`,
        }),
      ]}
    />
  );
}
