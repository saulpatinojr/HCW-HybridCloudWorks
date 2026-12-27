import React from 'react';
import { routes } from '@/lib/routeFactory';
import AnsibleArt from '@/components/landing/art/AnsibleArt';
import ProviderLandingTemplate from '@/components/shared/ProviderLandingTemplate';
import {
  DesignCards,
  learningTracksSection,
  quickLinksSection,
} from '@/pages/shared/landing/LandingSections';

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

const LEARNING = [
  {
    code: 'RHCE',
    title: 'Red Hat Certified Engineer',
    difficulty: 'Professional',
    duration: '~4 months',
    skills: ['Playbooks', 'Roles', 'Vault'],
  },
  {
    code: 'EX374',
    title: 'Developing Automation with AAP',
    difficulty: 'Specialist',
    duration: '~3 months',
    skills: ['Collections', 'EEs', 'CI/CD'],
  },
  {
    code: 'EX467',
    title: 'Managing Automation with AAP',
    difficulty: 'Specialist',
    duration: '~3 months',
    skills: ['Controller', 'Hub', 'RBAC'],
  },
];

export default function AnsibleLandingPage() {
  return (
    <ProviderLandingTemplate
      provider="ansible"
      hero={{
        title: 'Automation intelligence with Ansible',
        description:
          'Battle-tested playbooks, event-driven automation patterns, and enterprise workflows for the Red Hat Ansible Automation Platform.',
        art: <AnsibleArt />,
        cta: { label: 'Browse Code Patterns', to: routes.code('ansible') },
        stats: [
          { value: '2', suffix: '+', label: 'Pattern Collections' },
          { value: '3', label: 'Cert Tracks' },
          { value: '100', suffix: '%', label: 'Idempotent' },
        ],
      }}
      sections={[
        {
          title: 'Automation patterns',
          action: { label: 'All patterns', to: routes.code('ansible') },
          content: <DesignCards cards={CODE_CARDS} />,
        },
        quickLinksSection(QUICK_LINKS),
        learningTracksSection('ansible', LEARNING),
      ]}
    />
  );
}
