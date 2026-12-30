import React from 'react';
import { Link } from 'react-router';
import { routes, staticRoutes } from '@/lib/routeFactory';
import FinopsArt from '@/components/landing/art/FinopsArt';
import ProviderLandingTemplate from '@/components/shared/ProviderLandingTemplate';
import { CertPath, GuideCards, frameworksSection } from '@/pages/shared/landing/LandingSections';
import { staticBlueprints } from './architecture-blueprints';

/*
 * The designs by the FinOps Foundation's three phases. A slug opens that
 * design's page; a design with none yet opens the list.
 */
const PHASES = [
  {
    name: 'Inform',
    slugs: ['real-time-cost-dashboard', 'chargeback-allocation'],
    more: {
      title: 'Cost Allocation Blueprint',
      text: 'Comprehensive blueprints for multi-cloud cost allocation and shared services modeling at enterprise scale.',
    },
  },
  { name: 'Optimize', slugs: ['ri-savings-plan-automation', 'waste-identification-alerts'] },
  {
    name: 'Operate',
    slugs: ['budget-policy-framework', 'multi-cloud-cost-optimization'],
    more: {
      title: 'Cost Anomaly Architecture',
      text: 'Real-time anomaly detection patterns using cloud-native tools and FOCUS-compliant billing data pipelines.',
    },
  },
];

const DESIGNS_PATH = routes.architectureDesigns('finops');
const DESIGN_BY_SLUG = Object.fromEntries(
  staticBlueprints.map((blueprint) => [
    blueprint.slug,
    {
      title: blueprint.title,
      text: blueprint.description,
      to: `${DESIGNS_PATH}/${blueprint.slug}`,
    },
  ])
);

function PhasesPanel() {
  return (
    <div className="finops-phases">
      {PHASES.map((phase) => (
        <article key={phase.name} className="finops-phase">
          <h3 className="type-section-title">{phase.name}</h3>
          <ul>
            {[...phase.slugs.map((slug) => DESIGN_BY_SLUG[slug]), phase.more]
              .filter(Boolean)
              .map((design) => (
                <li key={design.title}>
                  <Link to={design.to ?? DESIGNS_PATH}>
                    <b>{design.title}</b>
                    <span className="text-sm">{design.text}</span>
                  </Link>
                </li>
              ))}
          </ul>
        </article>
      ))}
    </div>
  );
}

const FRAMEWORKS = [
  {
    name: 'FinOps Framework',
    description:
      'The FinOps Foundation open standard covering capabilities, domains, and personas for cloud financial management.',
  },
  {
    name: 'FOCUS Specification',
    description:
      'FinOps Open Cost & Usage Specification — a common schema for cloud billing data across AWS, Azure, GCP, and OCI.',
  },
  {
    name: 'Cloud Cost Maturity Model',
    description:
      'Five-stage model for assessing and advancing organizational cloud cost management practices.',
  },
];

const COURSES = [
  {
    title: 'FinOps Certified Practitioner',
    duration: '8 weeks',
    skills: ['FOCUS', 'Allocation', 'Optimization'],
  },
  {
    title: 'FinOps for Engineers',
    duration: '4 weeks',
    skills: ['Tagging', 'Budgets', 'Alerts'],
  },
];

/** Four of the columns, to show the point of FOCUS: each means one thing on every bill. */
const FOCUS_COLUMNS = [
  { name: 'BilledCost', meaning: 'What the invoice says' },
  { name: 'EffectiveCost', meaning: 'What it cost after discounts and commitments' },
  {
    name: 'ServiceCategory',
    meaning: 'Compute, storage, network and so on, in one list for every cloud',
  },
  { name: 'ChargePeriodStart', meaning: 'When the charge began' },
];

function FocusPanel() {
  return (
    <div className="grid gap-6 rounded-xl border bg-card p-6 lg:grid-cols-2 lg:gap-12 lg:p-8">
      <div>
        <p className="m-0 max-w-[60ch] text-ink-2">
          The FinOps Open Cost &amp; Usage Specification (FOCUS) is an open-source project to define
          a common schema for cloud billing data across AWS, Azure, GCP, and OCI.
        </p>
        <ul className="mt-4 list-disc pl-6 text-ink marker:text-link">
          {['FOCUS 1.4 common schema', 'Multi-vendor support', 'Attribution standards'].map(
            (item) => (
              <li key={item} className="py-1">
                {item}
              </li>
            )
          )}
        </ul>
        <Link to={routes.focus('finops')} className="hub-button mt-4">
          View the specification
        </Link>
      </div>
      <dl className="m-0">
        {FOCUS_COLUMNS.map((column) => (
          <div key={column.name} className="border-t py-3 first:border-t-0 lg:first:pt-0">
            <dt className="font-mono text-ink">{column.name}</dt>
            <dd className="m-0 text-ink-2">{column.meaning}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function LearningPanel() {
  return (
    <div className="flex flex-col gap-8">
      <CertPath certs={COURSES} linkFor={() => routes.education('finops')} />
      <GuideCards
        columns={1}
        guides={[
          {
            name: 'Planned cost tools',
            description:
              'Zombie Hunter, Bill Decoder, and two more cost tools are planned. None is built yet.',
            to: `${staticRoutes.tools}#planned`,
          },
        ]}
      />
    </div>
  );
}

export default function FinOpsLandingPage() {
  return (
    <ProviderLandingTemplate
      provider="finops"
      hero={{
        title: 'Cloud financial intelligence with FinOps',
        description:
          'The central hub for FinOps standards, open-source cost specifications, and architectural best practices for the modern enterprise.',
        art: <FinopsArt />,
        cta: { label: 'Browse Architectures', to: routes.architectureDesigns('finops') },
        also: { label: 'Read about FOCUS 1.4', to: routes.focus('finops') },
        stats: [
          { value: '6', label: 'Framework Domains' },
          { value: '1.4', label: 'FOCUS Schema' },
          { value: '2', label: 'Learning Paths' },
        ],
      }}
      sections={[
        {
          title: 'Inform, optimize, operate',
          action: { label: 'All blueprints', to: DESIGNS_PATH },
          content: <PhasesPanel />,
        },
        {
          title: 'Focus on FOCUS 1.4',
          action: { label: 'FOCUS hub', to: routes.focus('finops') },
          content: <FocusPanel />,
        },
        frameworksSection('finops', FRAMEWORKS),
        {
          title: 'Certifications and tools',
          action: { label: 'Learning hub', to: routes.education('finops') },
          content: <LearningPanel />,
        },
      ]}
    />
  );
}
