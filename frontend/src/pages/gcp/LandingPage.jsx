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
import { staticBlueprints } from './architecture-blueprints';

const ARCHITECTURE_CARDS = [
  {
    title: 'Streaming Analytics Platform',
    text: 'Pub/Sub ingestion, Dataflow processing, BigQuery warehousing, and Looker dashboards with governance controls.',
    tags: ['Pub/Sub', 'Dataflow', 'BigQuery'],
  },
  {
    title: 'Enterprise GKE Blueprint',
    text: 'Private GKE clusters, Workload Identity, policy guardrails, and GitOps deployment for production workloads.',
    tags: ['GKE', 'IAM', 'GitOps'],
  },
];

const DESIGNS = [...ARCHITECTURE_CARDS, ...blueprintDesigns('gcp', staticBlueprints)];

const FRAMEWORKS = [
  {
    name: 'Google Cloud Architecture Framework',
    description:
      'Six areas of system design for reliable, secure, high-performing, cost-optimized GCP workloads.',
  },
  {
    name: 'Google Cloud Adoption Framework',
    description:
      "Assess and improve your organization's cloud maturity across four themes: Learn, Lead, Scale, Secure.",
  },
  {
    name: 'Google Cloud Landing Zone',
    description:
      'Prescriptive, automated foundational environment for deploying GCP workloads with security and governance.',
  },
];

const CERTS = [
  {
    code: 'ACE',
    title: 'Associate Cloud Engineer',
    difficulty: 'Associate',
    duration: '~3 months',
    skills: ['Compute', 'Storage', 'Networking'],
  },
  {
    code: 'PCA',
    title: 'Professional Cloud Architect',
    difficulty: 'Professional',
    duration: '~6 months',
    skills: ['Architecture', 'GKE', 'Multi-Region'],
  },
  {
    code: 'PDE',
    title: 'Professional Data Engineer',
    difficulty: 'Professional',
    duration: '~6 months',
    skills: ['BigQuery', 'Dataflow', 'Pub/Sub'],
  },
];

export default function GCPLandingPage() {
  return (
    <ProviderLandingTemplate
      provider="gcp"
      hero={{
        title: 'Architecture intelligence for Google Cloud',
        description:
          "Unlock Google Cloud's data and AI capabilities with production-ready architectures for streaming analytics, enterprise GKE deployments, and machine learning pipelines — from Pub/Sub ingestion to BigQuery warehousing.",
        art: <GcpArt />,
        cta: { label: 'Explore Architectures', to: routes.architectureDesigns('gcp') },
        stats: [
          { value: '6', label: 'Framework Areas' },
          { value: '2', suffix: '+', label: 'Reference Designs' },
          { value: '3', label: 'Cert Tracks' },
        ],
      }}
      sections={[
        designsSection('gcp', 'Google Cloud reference architectures', DESIGNS, { columns: 3 }),
        frameworksSection('gcp', FRAMEWORKS),
        episodesSection('gcp', 'Google Cloud podcasts'),
        certTracksSection('gcp', {
          certs: CERTS,
          linkFor: () => routes.education('gcp'),
        }),
      ]}
    />
  );
}
