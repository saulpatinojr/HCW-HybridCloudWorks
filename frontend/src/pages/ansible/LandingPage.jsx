import React from 'react';
import { routes } from '@/lib/routeFactory';
import AnsibleArt from '@/components/landing/art/AnsibleArt';
import ProviderLandingTemplate from '@/components/shared/ProviderLandingTemplate';
import {
  DesignCards,
  certTracksSection,
  quickLinksSection,
} from '@/pages/shared/landing/LandingSections';
import { firstOpenButton, hasPublished, useHubStats } from '@/pages/shared/landing/hubFigures';
import * as catalogue from '@/data/ansible/education';

const CODE_CARDS = [
  {
    title: 'Playbook Patterns',
    text: 'Idempotent, role-driven playbooks for configuration management across Linux, Windows, and network devices.',
    tags: ['Roles', 'Idempotency', 'Vault'],
    to: routes.code('ansible'),
  },
  {
    title: 'Event-Driven Automation',
    text: 'Rulebooks and event sources that trigger remediation automatically — self-healing infrastructure with Ansible EDA.',
    tags: ['Rulebooks', 'Webhooks', 'Remediation'],
    to: routes.code('ansible'),
  },
];

const QUICK_LINKS = [
  {
    name: 'Code Patterns',
    description: 'Playbooks, roles, and automation snippets from Coder Corner.',
    to: routes.code('ansible'),
  },
  {
    name: 'Automation Blog',
    description: 'Playbook design and platform engineering deep dives.',
    to: routes.blog('ansible'),
  },
  {
    name: 'Ansible News',
    description: 'Latest from the Ansible and Red Hat ecosystem.',
    to: routes.rss('ansible'),
  },
  {
    name: 'Certification Prep',
    description: 'RHCE and Ansible Automation Platform learning tracks.',
    to: routes.education('ansible'),
  },
];

/** The stops of the certification path, by their ids in the Ansible catalogue. */
export const CERT_PATH = ['rhce', 'ex374', 'ex467'];

export default function AnsibleLandingPage() {
  const stats = useHubStats({ provider: 'ansible', catalogue });
  // The code list is the main button only once something is published there.
  const cta = firstOpenButton([
    {
      label: 'Browse Code Patterns',
      to: routes.code('ansible'),
      open: hasPublished('ansible', 'code', 'coder-corner'),
    },
    { label: 'Explore Certifications', to: routes.education('ansible') },
  ]);
  return (
    <ProviderLandingTemplate
      provider="ansible"
      hero={{
        title: 'Automation intelligence with Ansible',
        description:
          'Playbooks, event-driven automation patterns, and enterprise workflows for the Red Hat Ansible Automation Platform.',
        art: <AnsibleArt />,
        cta,
        stats,
      }}
      sections={[
        {
          title: 'Automation patterns',
          action: { label: 'All patterns', to: routes.code('ansible') },
          content: <DesignCards cards={CODE_CARDS} />,
        },
        quickLinksSection(QUICK_LINKS),
        certTracksSection('ansible', { catalogue, ids: CERT_PATH }),
      ]}
    />
  );
}
