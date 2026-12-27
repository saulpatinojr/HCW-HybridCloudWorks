import React, { useState } from 'react';
import { Helmet } from 'react-helmet-async';
import CodeSample from '@/components/shared/CodeSample';
import FilterChips from '@/components/shared/FilterChips';
import PageIntro from '@/components/shared/PageIntro';
import PageSection from '@/components/shared/PageSection';
import ToolConceptCard, { ToolFacts } from '@/pages/shared/ToolConceptCard';

const LINTED = `name: CI Build
on: [push]
jobs:
  build:
    runs-on: ubuntu-latest

# Syntax validated`;

const TOOLS = [
  {
    title: 'Workflow Linter',
    kind: 'CI/CD',
    badge: 'Active',
    text: 'YAML validation and best practices.',
    panel: <CodeSample label="Example workflow file" code={LINTED} />,
    actions: ['Launch Tool', 'Documentation'],
  },
  {
    title: 'Secret Scanner',
    kind: 'Security',
    badge: 'Beta',
    text: 'A simulation of finding a leaked secret in a repository.',
    panel: (
      <ToolFacts
        facts={[
          ['Scanning', '78%'],
          ['Line 42', 'Potential AWS key found'],
        ]}
      />
    ),
    actions: ['Launch Simulator', 'Documentation'],
  },
  {
    title: 'Action Runner Estimator',
    kind: 'CI/CD',
    text: 'Predicts what a workflow will cost and how long it will take.',
    panel: (
      <ToolFacts
        facts={[
          ['Estimated cost', '$42.50/mo'],
          ['Build time', '4m 12s'],
          ['Based on', '200 monthly commits, 4 parallel jobs'],
        ]}
      />
    ),
    actions: ['Calculate', 'Documentation'],
  },
  {
    title: 'Dependency Graph',
    kind: 'Security',
    text: 'Draws what a repository depends on, one node for each package.',
    panel: (
      <svg
        viewBox="0 0 240 96"
        role="img"
        aria-label="A repository joined to four packages"
        className="mx-auto block w-full max-w-60 text-tone"
      >
        <g stroke="currentColor" strokeWidth="2">
          <path d="M120 48 44 20M120 48 52 80M120 48l76-26M120 48l68 30" />
        </g>
        <circle cx="120" cy="48" r="14" fill="hsl(var(--primary))" />
        <g fill="currentColor">
          <circle cx="44" cy="20" r="8" />
          <circle cx="52" cy="80" r="8" />
          <circle cx="196" cy="22" r="8" />
          <circle cx="188" cy="78" r="8" />
        </g>
      </svg>
    ),
    actions: ['Visualize Repo', 'Documentation'],
  },
];

export default function GitHubToolsPage() {
  const [kind, setKind] = useState('All');
  const shown = TOOLS.filter((tool) => kind === 'All' || tool.kind === kind);
  return (
    <>
      <Helmet>
        <title>GitHub Developer Tools Suite - Hybrid Cloud Works</title>
      </Helmet>
      <div className="page-shell">
        <PageIntro
          title="GitHub Developer Tools Suite"
          lead="Utilities for modern DevOps in one place. Validate workflows, scan for secrets, and visualize dependencies in real time."
        />
        <PageSection
          title="Available Tools"
          actions={
            <FilterChips
              label="Kind of tool"
              options={['All', 'Security', 'CI/CD']}
              value={kind}
              onChange={setKind}
            />
          }
        >
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {shown.map(({ kind: _kind, panel, ...tool }) => (
              <ToolConceptCard key={tool.title} headingLevel="h3" {...tool}>
                {panel}
              </ToolConceptCard>
            ))}
          </div>
        </PageSection>
      </div>
    </>
  );
}
