import React from 'react';
import { Link } from 'react-router';
import { Helmet } from 'react-helmet-async';
import PageIntro from '@/components/shared/PageIntro';
import PageSection from '@/components/shared/PageSection';
import { Button } from '@/components/ui/button';
import { routes } from '@/lib/routeFactory';
import ToolConceptCard, { ToolFacts } from '@/pages/shared/ToolConceptCard';

const ACTIONS = ['Launch Tool', 'API Docs'];

const TOOLS = [
  {
    title: 'FOCUS 1.4 Schema Validator',
    badge: 'Cloud Functions',
    text: 'Validate your billing data against the FinOps Open Cost & Usage Specification (FOCUS) 1.4 schema. Detects type mismatches and missing mandatory columns.',
    facts: [
      ['Last run', '2m ago'],
      ['Success', '98.5%'],
    ],
  },
  {
    title: 'Zombie Resource Hunter',
    badge: 'K8s Microservice',
    text: 'Scan your connected cloud accounts for detached volumes, unassociated IPs, and idle load balancers. Generates immediate remediation scripts.',
    facts: [['Resources scanned', '12 idle found']],
  },
  {
    title: 'Unit Economics Simulator',
    badge: 'PySpark Job',
    text: 'Model future costs based on business metrics (e.g., cost per transaction, cost per active user). Adjust sliders to simulate scaling scenarios.',
    facts: [['Simulation accuracy', '+/- 5% variance']],
  },
  {
    title: 'Cloud Bill Decoder',
    badge: 'AI Inference',
    text: 'Upload complex CSV export files (CUR/Billing Export) and get a natural language explanation of cost drivers, support charges, and mysterious SKUs.',
    facts: [['Processing speed', '~150MB/s']],
  },
];

const USAGE = [
  ['Calls this month', '45,231'],
  ['Error rate', '0.02%'],
  ['Average latency', '124ms'],
  ['Next invoice', '$0.00'],
];

export default function ToolsPage() {
  return (
    <>
      <Helmet>
        <title>FinOps Technical Tools Suite - Hybrid Cloud Works</title>
      </Helmet>
      <div className="page-shell">
        <PageIntro
          title="Technical Tools Suite"
          lead="Backend-powered utilities for cloud cost analysis, anomaly detection, and FOCUS schema standardization. Beta."
          aside={
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline">
                Request History
              </Button>
              <Button type="button">New Project</Button>
            </div>
          }
        />
        <div className="page-sections">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {TOOLS.map(({ facts, ...tool }) => (
              <ToolConceptCard key={tool.title} actions={ACTIONS} {...tool}>
                <ToolFacts facts={facts} />
              </ToolConceptCard>
            ))}
          </div>
          <PageSection
            title="Your API Usage"
            actions={
              <Link className="font-semibold text-link hover:underline" to={routes.tools('finops')}>
                View full report
              </Link>
            }
          >
            <dl className="m-0 grid grid-cols-2 gap-x-6 gap-y-8 rounded-xl bg-low p-6 md:grid-cols-4 md:p-8">
              {USAGE.map(([label, value]) => (
                <div key={label}>
                  <dt className="text-ink-2">{label}</dt>
                  <dd className="m-0 mt-1 text-2xl font-semibold text-ink">{value}</dd>
                </div>
              ))}
            </dl>
          </PageSection>
        </div>
      </div>
    </>
  );
}
