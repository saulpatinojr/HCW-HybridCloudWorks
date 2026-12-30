import React from 'react';
import { routes } from '@/lib/routeFactory';
import ArticleList from '@/components/shared/ArticleList';
import GithubArt, { GithubSquares } from '@/components/landing/art/GithubArt';
import ProviderLandingTemplate from '@/components/shared/ProviderLandingTemplate';
import { DesignCards, GuideCards, certTracksSection } from '@/pages/shared/landing/LandingSections';
import { hasPublished, useHubStats } from '@/pages/shared/landing/hubFigures';
import * as catalogue from '@/data/github/certifications';
import { useCoderCornerData } from '@/hooks/useCoderCornerData';

/*
 * NOTE: links previously pointed at /github/frameworks (404 — GitHub is not
 * handled by the frameworks dispatcher) and used the undefined `gh-blue`
 * utility class. All links now target live routes and theme tokens.
 */

const ACTION_CARDS = [
  {
    title: 'Workflow Templates',
    text: 'Production-ready reusable workflows for CI/CD, security scanning, and automated releases. Plug and play into any repository.',
    tags: ['Node.js', 'Python', 'Go'],
    to: routes.workflows('github'),
  },
  {
    title: 'Security Scanning',
    text: 'CodeQL analysis, Dependabot automation, secret scanning, and SBOM generation for enterprise repositories.',
    tags: ['CodeQL', 'Dependabot', 'SBOM'],
    to: routes.code('github'),
  },
];

const PRACTICES = [
  {
    name: 'GitHub Flow',
    description:
      'Lightweight, branch-based workflow for teams of any size. Branch, commit, PR, review, deploy.',
    to: routes.workflows('github'),
  },
  {
    name: 'GitHub Actions Patterns',
    description:
      'Reusable workflow patterns for CI/CD, security scanning, release automation, and dependency management.',
    to: routes.workflows('github'),
  },
  {
    name: 'GitHub Advanced Security',
    description:
      'Code scanning with CodeQL, secret scanning, Dependabot alerts, and supply chain security for enterprise repos.',
    to: routes.code('github'),
  },
];

/** The stops of the certification path, by their ids in the GitHub catalogue. */
export const CERT_PATH = ['gh-900', 'gh-200', 'gh-500'];

function CoderCornerPanel() {
  const { items, loading, error } = useCoderCornerData('github');
  const visible = items.slice(0, 3);

  if (visible.length > 0) {
    return (
      <ArticleList
        items={visible.map((item) => ({
          key: item.id,
          to: `${routes.code('github')}/${item.slug}`,
          title: item.title,
          text: item.description,
          date: item.date,
        }))}
      />
    );
  }
  let state = 'No code tutorials published yet.';
  if (loading) state = 'Loading community scripts…';
  else if (error) state = 'The code tutorials could not be loaded. Please try again shortly.';
  return (
    <p
      className="rounded-xl border bg-card px-6 py-8 text-ink-2"
      role={error && !loading ? 'alert' : undefined}
    >
      {state}
    </p>
  );
}

export default function GitHubLandingPage() {
  const stats = useHubStats({ provider: 'github', catalogue });
  // The second button opens the code list only once something is published there.
  const also = hasPublished('github', 'code', 'coder-corner')
    ? { label: 'Open the code', to: routes.code('github') }
    : undefined;
  return (
    <ProviderLandingTemplate
      provider="github"
      hero={{
        title: 'Engineering intelligence with GitHub',
        description:
          'Next-gen automation workflows, deep repo insights, and community-driven scripts for the modern DevOps engineer.',
        art: <GithubArt />,
        under: <GithubSquares />,
        cta: { label: 'Browse Workflows', to: routes.workflows('github') },
        also,
        stats,
      }}
      sections={[
        {
          title: 'GitHub Actions library',
          action: { label: 'All workflows', to: routes.workflows('github') },
          content: <DesignCards cards={ACTION_CARDS} />,
        },
        {
          title: 'Code',
          action: { label: 'All code tutorials', to: routes.code('github') },
          content: <CoderCornerPanel />,
        },
        {
          title: 'Engineering practices',
          content: <GuideCards guides={PRACTICES} />,
        },
        certTracksSection('github', { catalogue, ids: CERT_PATH }),
      ]}
    />
  );
}
