import React from 'react';
import { Helmet } from 'react-helmet-async';
import {
  EducationHero,
  LearningPathsSection,
  LearningResourcesSection,
  OfficialLinksSection,
} from '@/pages/shared/education/EducationSections';
import CertificationCarouselSection from '@/components/education/CertificationCarouselSection';
import { useCertificationCarousel } from '@/components/education/useCertificationCarousel';
import FeaturedCertSection from '@/components/education/FeaturedCertSection';
import RetiringCertifications from '@/components/education/RetiringCertifications';
import { useCertRetirements } from '@/hooks/useCertRetirements';
import { DATA_AS_OF, DATA_SOURCE, certifications as catalogue } from '@/data/finops/education';

// ── Constants ────────────────────────────────────────────────────────────────

const FILTER_LEVELS = ['All', 'Practitioner', 'Professional', 'Expert'];
const STATUS_FILTER = ['All', 'Active'];
const VISIBLE_COUNT = 4;

/** The hub's own link to the issuer's full catalogue, under the featured credential. */
const ALL_CERTS = {
  href: 'https://www.finops.org/certification/',
  label: 'All FinOps certifications',
};

/** The "Getting Started" card beside the catalogue: where a newcomer begins. */
const GETTING_STARTED = {
  text: 'New to FinOps? FOCP (FinOps Certified Practitioner) is the standard entry point and prerequisite knowledge for all advanced FinOps roles.',
  href: 'https://www.finops.org/certification/finops-certified-practitioner/',
  label: 'Start with FOCP',
};

// ── Data ─────────────────────────────────────────────────────────────────────

// The certification catalogue is src/data/finops/education.js (#461 item 11),
// verified against learn.finops.org and dated; only the page-local learning
// paths and resources stay here.

const learningPaths = [
  {
    id: 0,
    certCode: 'FOCP',
    title: 'FinOps Practitioner Path',
    level: 'Beginner',
    hours: 20,
    description:
      'Build a strong FinOps foundation with cloud cost fundamentals, the FOCUS 1.4 schema, allocation strategies, and optimization patterns for practitioners.',
    modules: [
      { title: 'Cloud Cost Fundamentals' },
      { title: 'FOCUS 1.4 Schema Overview' },
      { title: 'Allocation & Showback' },
      { title: 'Cost Optimization Patterns' },
    ],
    certUrl: 'https://learn.finops.org/path/finops-certified-practitioner-self-paced',
  },
  {
    id: 1,
    certCode: 'FOCE',
    title: 'FinOps Certified Engineer Path',
    level: 'Intermediate',
    hours: 15,
    description:
      'Apply FinOps practices in engineering workflows — tagging governance, budget policies, rightsizing, spot instance usage, and FinOps API automation.',
    modules: [
      { title: 'Tagging Strategies' },
      { title: 'Budget Alerts & Policies' },
      { title: 'Rightsize & Spot' },
      { title: 'Automation with FinOps APIs' },
    ],
    certUrl: 'https://learn.finops.org/page/finops-certified-engineer',
  },
  {
    id: 2,
    certCode: 'FOCB',
    title: 'FinOps Professional Path',
    level: 'Advanced',
    hours: 40,
    description:
      'Lead FinOps culture and strategy across the organization — from multi-cloud governance and benchmarking to executive-level financial reporting.',
    modules: [
      { title: 'FinOps Strategy & Culture' },
      { title: 'Multi-Cloud Governance' },
      { title: 'Benchmarking' },
      { title: 'Executive Reporting' },
    ],
    certUrl: 'https://learn.finops.org/path/finops-certified-professional',
  },
];

const resources = [
  {
    id: 'finops-foundation',
    title: 'FinOps Foundation Site',
    description:
      'The official FinOps Foundation — home of the FinOps framework, community, certifications, and working groups.',
    type: 'Community',
    icon: 'groups',
    url: 'https://www.finops.org/',
  },
  {
    id: 'focus-spec',
    title: 'FOCUS Spec Docs',
    description:
      'The FinOps Open Cost and Usage Specification (FOCUS) — a vendor-neutral billing data schema adopted by AWS, Azure, GCP, and OCI.',
    type: 'Specification',
    icon: 'description',
    url: 'https://focus.finops.org/',
  },
  {
    id: 'finops-x',
    title: 'FinOps X Conference Videos',
    description:
      'On-demand sessions from FinOps X — the flagship FinOps Foundation conference covering strategy, tooling, and real-world case studies.',
    type: 'Video',
    icon: 'play_circle',
    url: 'https://www.finops.org/community/finopsx/',
  },
  {
    id: 'cost-tools',
    title: 'Cloud Cost Tools',
    description:
      'The FinOps Landscape — the FinOps Foundation’s directory of cost visibility tools, services and training, grouped by FinOps Framework capability.',
    type: 'Tools',
    icon: 'build',
    url: 'https://www.finops.org/landscape/',
  },
  {
    id: 'finops-slack',
    title: 'FinOps Community Slack',
    description:
      'Join 10,000+ FinOps practitioners in the official FinOps Foundation Slack — ask questions, share learnings, and connect with peers.',
    type: 'Community',
    icon: 'chat',
    url: 'https://www.finops.org/community/',
  },
  {
    id: 'exam-guide',
    title: 'FinOps Practitioner Exam Guide',
    description:
      'Official exam guide with domains, objectives, and recommended study materials for the FinOps Certified Practitioner (FOCP) exam.',
    type: 'Exam Guide',
    icon: 'checklist',
    url: 'https://learn.finops.org/finops-certified-practitioner-certification-exam',
  },
];

/** The two big links to the issuer's own sites, near the top of the page. */
const OFFICIAL_LINKS = [
  {
    href: 'https://www.finops.org/',
    icon: 'workspace_premium',
    title: 'FinOps Foundation',
    address: 'finops.org',
    text: 'The official home of the FinOps framework, community, certifications, and working groups — the definitive resource for cloud financial management.',
  },
  {
    href: 'https://focus.finops.org/',
    icon: 'construction',
    title: 'FOCUS Specification',
    address: 'focus.finops.org',
    text: 'The FinOps Open Cost and Usage Specification — a vendor-neutral billing data schema adopted by AWS, Azure, Google Cloud, and OCI for normalized cost data.',
  },
];

// ── Page ─────────────────────────────────────────────────────────────────────

export default function FinOpsEducationPage() {
  const { certifications, live } = useCertRetirements('finops', catalogue);
  const carousel = useCertificationCarousel(certifications, {
    visibleCount: VISIBLE_COUNT,
    asOf: DATA_AS_OF,
  });

  const featuredCert = certifications.find((c) => c.featured);

  return (
    <>
      <Helmet>
        <title>FinOps Education &amp; Certifications | HCW</title>
        <meta
          name="description"
          content="FinOps Foundation certification prep, learning paths, and resources — covering the FinOps Certified Practitioner, Engineer, FOCUS Analyst, AI Value, Technology Value, and Professional credentials."
        />
        <meta property="og:title" content="FinOps Education & Certifications" />
        <meta
          property="og:description"
          content="Structured learning paths, certification prep, and curated resources for FinOps Foundation certifications."
        />
      </Helmet>

      <div className="page-shell flex-grow">
        <EducationHero
          title="FinOps Education & Certifications"
          levels={['Practitioner', 'Professional', 'Expert']}
        >
          Master cloud financial management with FinOps Foundation certifications, from Practitioner
          fundamentals through Professional-level strategy and engineering tracks.
        </EducationHero>

        <OfficialLinksSection links={OFFICIAL_LINKS} />

        <FeaturedCertSection
          featuredCert={featuredCert}
          certifications={certifications}
          allCerts={ALL_CERTS}
          today={carousel.today}
          gettingStarted={GETTING_STARTED}
        />

        <CertificationCarouselSection
          asOf={DATA_AS_OF}
          source={DATA_SOURCE}
          filterLevels={FILTER_LEVELS}
          statusFilters={STATUS_FILTER}
          carousel={carousel}
        />

        <RetiringCertifications
          provider="finops"
          certifications={certifications}
          live={live}
          today={carousel.today}
          asOf={DATA_AS_OF}
          className="mb-16"
        />

        <LearningPathsSection paths={learningPaths} issuer="FinOps Foundation" />

        <LearningResourcesSection resources={resources} />
      </div>
    </>
  );
}
