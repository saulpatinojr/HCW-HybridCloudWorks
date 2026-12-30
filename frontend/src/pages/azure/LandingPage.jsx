import React from 'react';
import { routes, staticRoutes } from '@/lib/routeFactory';
import AzureArt from '@/components/landing/art/AzureArt';
import DesignExplorer from '@/components/landing/DesignExplorer';
import ProviderLandingTemplate from '@/components/shared/ProviderLandingTemplate';
import {
  certTracksSection,
  episodesSection,
  frameworksSection,
} from '@/pages/shared/landing/LandingSections';
import { useHubStats } from '@/pages/shared/landing/hubFigures';
import * as catalogue from '@/data/azure/certifications';
import { staticBlueprints } from './architecture-blueprints';
import { useInterviewList } from '@/pages/azure/InterviewsPage';

/** The designs of the Azure architecture pages, each opening its own page. */
const DESIGNS = staticBlueprints.map((blueprint) => ({
  slug: blueprint.slug,
  title: blueprint.title,
  note: `${blueprint.category}, level ${blueprint.level}`,
  description: blueprint.description,
  to: `${routes.architectureDesigns('azure')}/${blueprint.slug}`,
}));

/*
 * Frameworks the pillar list does not cover, in words only: no count is typed
 * here. The second opens the Landing Zone Builder, which the hub's opening
 * links too.
 */
const OTHER_FRAMEWORKS = [
  {
    name: 'Cloud Adoption Framework',
    description:
      'Microsoft guidance for end-to-end Azure adoption — strategy, planning, readiness, and governance at enterprise scale.',
  },
  {
    name: 'Azure Landing Zones',
    description:
      'Prescriptive architecture and platform accelerators for deploying governed Azure environments at scale.',
    to: staticRoutes.landingZone,
  },
];

/** The stops of the certification path, by their ids in the Azure catalogue. */
export const CERT_PATH = ['az-104', 'az-305', 'az-400', 'ai-103'];

// Azure's interviews, linked from here and not from the header: the header's
// toolbar is a fixed grid of nine slots and a tenth link overflowed it.
// Carries no interview text: the card is the same sentence whatever is
// published, and whether it shows at all is read live from the public list
// (ADR 0040, D6; the pre-render seeds the same key from the manifest).
//
// The book view is promised only where it is offered: a wide screen, and a
// visitor who has not asked for less motion (pages/azure/InterviewsPage.jsx).
// Saying it to everyone would promise a phone something it does not get.
function InterviewsCard() {
  return (
    <p className="max-w-[70ch] rounded-xl border bg-card p-6 text-ink-2">
      Conversations with people building and running Microsoft Azure, written up in full to read as
      an article. On a wide screen there is also a book view that turns the pages.
    </p>
  );
}

export default function LandingPage() {
  const { interviews } = useInterviewList();
  const hasInterviews = interviews.length > 0;
  const stats = useHubStats({ provider: 'azure', blueprints: staticBlueprints, catalogue });
  return (
    <ProviderLandingTemplate
      provider="azure"
      hero={{
        title: 'Architecture intelligence for Azure',
        description:
          'Deploy enterprise-grade Azure landing zones with Terraform-driven infrastructure as code, hub-spoke networks with ExpressRoute connectivity, and layered network security.',
        art: <AzureArt />,
        cta: { label: 'Explore Architectures', to: routes.architectureDesigns('azure') },
        also: { label: 'Build a landing zone', to: staticRoutes.landingZone },
        stats,
      }}
      sections={[
        {
          title: 'Azure reference architectures',
          action: { label: 'All designs', to: routes.architectureDesigns('azure') },
          content: <DesignExplorer designs={DESIGNS} first="enterprise-hub-spoke-landing-zone" />,
        },
        frameworksSection('azure', OTHER_FRAMEWORKS),
        episodesSection('azure', 'Azure podcasts'),
        // Only once there is a published interview (the live list above).
        ...(hasInterviews
          ? [
              {
                title: 'Interviews',
                action: { label: 'All interviews', to: routes.interviews('azure') },
                content: <InterviewsCard />,
              },
            ]
          : []),
        certTracksSection('azure', {
          catalogue,
          ids: CERT_PATH,
          linkFor: (stop) => `/azure/education/${stop.slug}`,
        }),
      ]}
    />
  );
}
