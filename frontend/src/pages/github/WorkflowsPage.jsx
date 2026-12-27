import React, { useState } from 'react';
import { Helmet } from 'react-helmet-async';
import CodeSample from '@/components/shared/CodeSample';
import FilterChips from '@/components/shared/FilterChips';
import PageIntro from '@/components/shared/PageIntro';
import PageSection from '@/components/shared/PageSection';
import { Button, buttonVariants } from '@/components/ui/button';
import { copyText } from '@/lib/clipboard';
import { routes } from '@/lib/routeFactory';

const ALL = 'All Workflows';

/** The catalog: each workflow with the lines that matter in it. */
const WORKFLOWS = [
  {
    kind: 'CI Pipelines',
    title: 'Node.js CI Matrix',
    text: 'Standardized parallel testing across multiple Node.js versions (16, 18, 20) and OS environments. Includes caching for npm modules to speed up builds.',
    code: `name: Node CI
on: [push]
jobs:
  build:
    runs-on: ubuntu-latest
    strategy:
      matrix:
        node: [16, 18, 20]
    steps:
      # Check out code
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4`,
  },
  {
    kind: 'Security',
    title: 'Trivy Container Scan',
    text: 'Vulnerability scanning for container images before pushing to registry.',
    code: `uses: aquasecurity/trivy-action@0.16.1
with:
  image-ref: 'my-app:\${{ github.sha }}'`,
  },
  {
    kind: 'CD & Releases',
    title: 'Auto Semantic Release',
    text: 'Automated versioning and changelog generation based on conventional commits.',
    code: `uses: cycjimmy/semantic-release-action@v4
env:
  GITHUB_TOKEN: \${{ secrets.GITHUB_TOKEN }}`,
  },
  {
    kind: 'Automation',
    title: 'Stale Issue Closer',
    text: 'Automatically identify and close stale issues and PRs to keep backlog clean.',
    code: `uses: actions/stale@v9
with:
  days-before-stale: 30`,
  },
];

const KINDS = [ALL, ...new Set(WORKFLOWS.map((workflow) => workflow.kind))];

/** Example release notes, as the page has always shown them. */
const UPDATES = [
  ['actions/checkout v4.1.2', 'Performance improvements for sparse checkouts.'],
  ['docker/build-push v5.3', 'Added provenance generation support.'],
  ['aws-actions/configure v4', 'Node 20 runtime update.'],
];

const DESIGNS = [
  ['AWS EKS', routes.landing('aws')],
  ['Azure', routes.landing('azure')],
  ['GCP Cloud Run', routes.landing('gcp')],
];

/** One workflow: what it is for, its YAML, and a button that copies the YAML. */
function WorkflowCard({ workflow }) {
  const [copied, setCopied] = useState(null);
  const say = { true: 'Copied', false: 'Not copied, select the text' }[copied] ?? 'Copy YAML';
  return (
    <article className="flex min-w-0 flex-col gap-4 rounded-xl border border-border bg-card p-6">
      <div>
        <h3 className="type-card-title text-ink">{workflow.title}</h3>
        <p className="mt-2 text-ink-2">{workflow.text}</p>
      </div>
      <div className="grow">
        <CodeSample label={`${workflow.title} workflow`} code={workflow.code} />
      </div>
      <Button
        type="button"
        variant="secondary"
        className="self-start"
        aria-live="polite"
        onClick={async () => setCopied(await copyText(workflow.code))}
      >
        {say}
      </Button>
    </article>
  );
}

export default function GitHubWorkflowsPage() {
  const [kind, setKind] = useState(ALL);
  const shown = WORKFLOWS.filter((workflow) => kind === ALL || workflow.kind === kind);
  return (
    <>
      <Helmet>
        <title>GitHub Actions Catalog Hub - Hybrid Cloud Works</title>
      </Helmet>
      <div className="page-shell">
        <PageIntro
          title="GitHub Actions Workflow Catalog"
          lead="Proven CI/CD patterns, security scans, and automation workflows in one place. Copy, paste, and ship faster."
        />
        <div className="page-sections">
          <section aria-label="Workflows">
            <FilterChips
              label="Kind of workflow"
              options={KINDS}
              value={kind}
              onChange={setKind}
              className="mb-6"
            />
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {shown.map((workflow) => (
                <WorkflowCard key={workflow.title} workflow={workflow} />
              ))}
            </div>
          </section>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <section className="rounded-xl bg-soft p-6 text-on-soft md:p-8">
              <h2 className="type-card-title">Pin your actions</h2>
              <p className="mt-2">
                Always reference actions by commit SHA instead of tags (for example{' '}
                <code className="font-mono text-sm">@v1</code>) to prevent supply chain attacks from
                mutable refs.
              </p>
            </section>
            <section className="rounded-xl bg-low p-6 md:p-8">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="type-card-title text-ink">Latest Updates</h2>
                <a className="font-semibold text-link hover:underline" href={routes.rss('github')}>
                  View all
                </a>
              </div>
              <ul className="m-0 mt-4 list-none space-y-3 p-0">
                {UPDATES.map(([name, text]) => (
                  <li key={name}>
                    <p className="m-0 font-semibold text-ink">{name}</p>
                    <p className="m-0 text-ink-2">{text}</p>
                  </li>
                ))}
              </ul>
            </section>
          </div>

          <PageSection
            title="Need a full architecture?"
            lead="See complete reference implementations combining Terraform, Kubernetes manifests, and these GitHub Actions."
          >
            <div className="flex flex-wrap gap-2">
              {DESIGNS.map(([label, href]) => (
                <a key={label} href={href} className={buttonVariants({ variant: 'outline' })}>
                  {label}
                </a>
              ))}
            </div>
          </PageSection>
        </div>
      </div>
    </>
  );
}
