import React from 'react';
import { routes, staticRoutes } from '@/lib/routeFactory';
import TerraformArt from '@/components/landing/art/TerraformArt';
import ProviderLandingTemplate from '@/components/shared/ProviderLandingTemplate';
import {
  DesignCards,
  learningTracksSection,
  quickLinksSection,
} from '@/pages/shared/landing/LandingSections';

/*
 * NOTE: links previously pointed at /terraform/frameworks and
 * /terraform/architecture-designs which 404 (Terraform is not handled by
 * the frameworks/architecture dispatchers). All links now target live
 * routes: /terraform/modules, /terraform/code, /terraform/education.
 */

const MODULE_CARDS = [
  {
    block: 'module "collections"',
    title: 'Module Collections',
    text: 'Curated, production-ready Terraform modules for common infrastructure patterns across AWS, Azure, and GCP.',
    tags: ['AWS', 'Azure', 'GCP'],
    to: routes.modules('terraform'),
  },
  {
    block: 'policy "sentinel"',
    title: 'Sentinel Policies',
    text: 'Policy-as-code with Sentinel and OPA for team workflows, drift detection, and VCS integration.',
    tags: ['Sentinel', 'OPA', 'Drift'],
    to: routes.modules('terraform'),
  },
];

const QUICK_LINKS = [
  {
    name: 'Reusable Modules',
    description: 'Production-ready modules for AWS, Azure, and GCP.',
    to: routes.modules('terraform'),
  },
  {
    name: 'Code Patterns',
    description: 'Terraform snippets and implementation notes from Coder Corner.',
    to: routes.code('terraform'),
  },
  {
    name: 'CI/CD Integration',
    description: 'Automated testing and deployment pipelines for IaC.',
    to: routes.tools('terraform'),
  },
  {
    name: 'Certification Prep',
    description: 'Terraform Associate and enterprise learning tracks.',
    to: routes.education('terraform'),
  },
];

const LEARNING = [
  {
    code: 'TA-004',
    title: 'Terraform Associate',
    difficulty: 'Associate',
    duration: '6 weeks',
    skills: ['HCL', 'State', 'Modules'],
  },
  {
    code: 'TF-MULTI',
    title: 'Multi-Cloud IaC',
    difficulty: 'Intermediate',
    duration: '8 weeks',
    skills: ['AWS', 'Azure', 'GCP'],
  },
  {
    code: 'HCP-TF',
    title: 'HCP Terraform Enterprise',
    difficulty: 'Professional',
    duration: '10 weeks',
    skills: ['Sentinel', 'OPA', 'Drift'],
  },
];

export default function TerraformLandingPage() {
  return (
    <ProviderLandingTemplate
      provider="terraform"
      hero={{
        title: 'Infrastructure intelligence with Terraform',
        description:
          'Master Terraform with battle-tested modules, multi-cloud patterns, and enterprise-grade IaC workflows.',
        art: <TerraformArt />,
        cta: { label: 'Browse Modules', to: routes.modules('terraform') },
        also: { label: 'Build a landing zone', to: staticRoutes.landingZone },
        stats: [
          { value: '12', label: 'Module Collections' },
          { value: '3', label: 'Cloud Providers' },
          { value: '40', suffix: '+', label: 'Ready-to-Use Modules' },
        ],
      }}
      sections={[
        {
          title: 'Terraform module library',
          action: { label: 'All modules', to: routes.modules('terraform') },
          content: <DesignCards cards={MODULE_CARDS} />,
        },
        quickLinksSection(QUICK_LINKS),
        learningTracksSection('terraform', LEARNING),
      ]}
    />
  );
}
