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
import { staticBlueprints } from './architecture-blueprints';
import { useInterviewList } from '@/pages/azure/InterviewsPage';

/** The designs of the Azure architecture pages, and one that has no page of its own yet. */
const DESIGNS = [
  ...staticBlueprints.map((blueprint) => ({
    slug: blueprint.slug,
    title: blueprint.title,
    note: `${blueprint.category}, level ${blueprint.level}`,
    description: blueprint.description,
    to: `${routes.architectureDesigns('azure')}/${blueprint.slug}`,
  })),
  {
    slug: 'aks-landing-zone',
    title: 'AKS Landing Zone',
    note: 'Containers',
    description:
      'Private AKS cluster with Azure CNI, Defender, workload identity, and integrated Container Registry.',
    to: routes.architectureDesigns('azure'),
  },
];

const FRAMEWORKS = [
  {
    name: 'Cloud Adoption Framework',
    description:
      'Microsoft guidance for end-to-end Azure adoption — strategy, planning, readiness, and governance at enterprise scale.',
  },
  {
    name: 'Well-Architected Framework',
    description:
      'Five pillars for building reliable, secure, cost-efficient, and operationally excellent Azure workloads.',
  },
  {
    name: 'Azure Landing Zones',
    description:
      'Prescriptive architecture and platform accelerators for deploying governed Azure environments at scale.',
  },
];

const CERTS = [
  {
    code: 'AZ-104',
    slug: 'az-104',
    title: 'Azure Administrator Associate',
    difficulty: 'Associate',
    duration: '~3 months',
    skills: ['Entra ID', 'Networking', 'Storage'],
  },
  {
    code: 'AZ-305',
    slug: 'az-305',
    title: 'Azure Solutions Architect Expert',
    difficulty: 'Expert',
    duration: '~6 months',
    skills: ['Landing Zones', 'Hybrid', 'Cost'],
  },
  {
    code: 'AZ-400',
    slug: 'az-400',
    title: 'Azure DevOps Engineer Expert',
    difficulty: 'Expert',
    duration: '~6 months',
    skills: ['Pipelines', 'GitHub', 'IaC'],
  },
  {
    code: 'AI-103',
    slug: 'ai-103',
    title: 'Azure AI Apps & Agents Developer',
    difficulty: 'Associate',
    duration: '~3 months',
    skills: ['Azure AI', 'OpenAI', 'Agents'],
    isBeta: true,
  },
];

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
  return (
    <ProviderLandingTemplate
      provider="azure"
      hero={{
        title: 'Architecture intelligence for Azure',
        description:
          'Deploy enterprise-grade Azure landing zones with Bicep-driven infrastructure as code, hub-spoke networks with ExpressRoute connectivity, private AKS clusters, and battle-tested security patterns.',
        art: <AzureArt />,
        cta: { label: 'Explore Architectures', to: routes.architectureDesigns('azure') },
        also: { label: 'Build a landing zone', to: staticRoutes.landingZone },
        stats: [
          { value: '5', label: 'WAF Pillars' },
          { value: '2', suffix: '+', label: 'Reference Designs' },
          { value: '4', label: 'Cert Tracks' },
        ],
      }}
      sections={[
        {
          title: 'Azure reference architectures',
          action: { label: 'All designs', to: routes.architectureDesigns('azure') },
          content: <DesignExplorer designs={DESIGNS} first="enterprise-hub-spoke-landing-zone" />,
        },
        frameworksSection('azure', FRAMEWORKS),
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
          certs: CERTS,
          linkFor: (cert) => `/azure/education/${cert.slug}`,
        }),
      ]}
    />
  );
}
