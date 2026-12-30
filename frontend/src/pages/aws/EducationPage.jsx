import React from 'react';
import { Helmet } from 'react-helmet-async';
import { Link } from 'react-router';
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
import PageSection from '@/components/shared/PageSection';
import { DATA_AS_OF, DATA_SOURCE, certifications as catalogue } from '@/data/aws/certifications';

// ── Constants ────────────────────────────────────────────────────────────────

const FILTER_LEVELS = ['All', 'Business', 'Foundational', 'Associate', 'Professional', 'Specialty'];
// This page narrows by level only; a card says when a certification is new or ending.
const STATUS_FILTER = ['All'];
const VISIBLE_COUNT = 4;

/** The issuer's full catalogue, under the featured credential. */
const ALL_CERTS = {
  href: 'https://aws.amazon.com/certification/',
  label: 'All AWS certifications',
};

// ── Data ─────────────────────────────────────────────────────────────────────

const learningPaths = [
  {
    id: 0,
    certCode: 'CLF-C02',
    title: 'Cloud Practitioner Path',
    level: 'Beginner',
    hours: 10,
    description:
      'Build cloud fluency from the ground up with core AWS concepts, services, billing, and the shared responsibility model.',
    modules: [
      { title: 'Cloud Concepts' },
      { title: 'AWS Core Services' },
      { title: 'Security & Compliance' },
      { title: 'Billing & Pricing' },
    ],
    certUrl: 'https://aws.amazon.com/certification/certified-cloud-practitioner/',
  },
  {
    id: 1,
    certCode: 'SAA-C03',
    title: 'Solutions Architect Path',
    level: 'Intermediate',
    hours: 40,
    description:
      'Design and implement resilient, high-performing, and cost-optimized architectures across core AWS services.',
    modules: [
      { title: 'Compute' },
      { title: 'Storage' },
      { title: 'Databases' },
      { title: 'Networking' },
      { title: 'Security' },
      { title: 'Cost Optimization' },
    ],
    certUrl: 'https://aws.amazon.com/certification/certified-solutions-architect-associate/',
  },
  {
    id: 2,
    certCode: 'DOP-C02',
    title: 'DevOps Engineer Path',
    level: 'Advanced',
    hours: 55,
    description:
      'Implement DevOps practices for CI/CD pipelines, infrastructure as code, monitoring, and incident management on AWS.',
    modules: [
      { title: 'CI/CD Pipelines' },
      { title: 'IaC with CloudFormation' },
      { title: 'Monitoring' },
      { title: 'Incident Response' },
    ],
    certUrl: 'https://aws.amazon.com/certification/certified-devops-engineer-professional/',
  },
];

const resources = [
  {
    id: 'ramp-up',
    title: 'AWS Ramp-Up Guides',
    description:
      'Curated learning journeys organized by role and domain — structured sequences of courses, videos, and labs to build AWS skills fast.',
    type: 'Learning Guides',
    icon: 'route',
    url: 'https://aws.amazon.com/training/ramp-up-guides/',
  },
  {
    id: 'training-live',
    title: 'AWS Training Live',
    description:
      'Live and on-demand training sessions hosted on Twitch by AWS instructors — free to watch, covering services, architecture patterns, and exam prep.',
    type: 'Live Training',
    icon: 'live_tv',
    url: 'https://aws.amazon.com/training/twitch/',
  },
  {
    id: 'well-architected',
    title: 'AWS Well-Architected Labs',
    description:
      'Hands-on labs aligned to the 6 pillars of the AWS Well-Architected Framework for building production-grade workloads.',
    type: 'Labs',
    icon: 'science',
    url: 'https://www.wellarchitectedlabs.com/',
  },
  {
    id: 'builder-center',
    title: 'AWS Builder Center',
    description:
      'Hands-on resources, technical guides, and community content for builders — sample code, tutorials, and architectural patterns from AWS experts.',
    type: 'Builder Resources',
    icon: 'handyman',
    url: 'https://builder.aws/',
  },
  {
    id: 'aws-docs',
    title: 'AWS Documentation',
    description:
      'Official service reference guides, quickstarts, tutorials, and API docs for every AWS product.',
    type: 'Documentation',
    icon: 'description',
    url: 'https://docs.aws.amazon.com/',
  },
  {
    id: 'workshops',
    title: 'AWS Workshops',
    description:
      'Self-paced technical workshops covering architecture patterns, security, machine learning, and operations on AWS.',
    type: 'Workshops',
    icon: 'build',
    url: 'https://workshops.aws/',
  },
];

/** The two big links to the issuer's own sites, near the top of the page. */
const OFFICIAL_LINKS = [
  {
    href: 'https://aws.amazon.com/certification/',
    icon: 'workspace_premium',
    title: 'AWS Certification Portal',
    address: 'aws.amazon.com/certification',
    text: 'Browse all AWS certifications, register for exams, view your certification transcript, and download digital badges from the official AWS portal.',
  },
  {
    href: 'https://skillbuilder.aws/',
    icon: 'model_training',
    title: 'AWS Skill Builder',
    address: 'skillbuilder.aws',
    text: '600+ courses, hands-on labs, practice exams, and game-based learning — the official AWS digital learning platform for all skill levels.',
  },
];

/** Hands-on assessments in a live AWS environment, each with its own page. */
const MICROCREDENTIALS = [
  {
    slug: 'aws-serverless-demonstrated',
    title: 'AWS Serverless Demonstrated',
    description:
      'Validates hands-on ability to build serverless applications using Lambda, API Gateway, and Step Functions.',
    tag: 'Serverless',
  },
  {
    slug: 'aws-agentic-ai-demonstrated',
    title: 'AWS Agentic AI Demonstrated',
    description:
      'Validates hands-on ability to build and troubleshoot agentic AI solutions using Amazon Bedrock Agents.',
    tag: 'Generative AI',
  },
  {
    slug: 'aws-incident-response-demonstrated',
    title: 'AWS Incident Response Demonstrated',
    description:
      'Validates hands-on ability to identify, contain, and remediate common AWS security incidents.',
    tag: 'Security',
  },
  {
    slug: 'aws-application-networking-demonstrated',
    title: 'AWS Application Networking Demonstrated',
    description:
      'Validates hands-on ability to configure application delivery and optimize performance on AWS.',
    tag: 'Networking',
  },
];

/** A certification's own page on this site. */
const certPage = (cert) => `/aws/education/${cert.slug}`;

// ── Page ─────────────────────────────────────────────────────────────────────

export default function AWSEducationPage() {
  const { certifications, live } = useCertRetirements('aws', catalogue);
  const carousel = useCertificationCarousel(certifications, {
    visibleCount: VISIBLE_COUNT,
    asOf: DATA_AS_OF,
  });

  const featuredCert = certifications.find((c) => c.featured);

  return (
    <>
      <Helmet>
        <title>AWS Education &amp; Certifications | HCW</title>
        <meta
          name="description"
          content="AWS certification prep, learning paths, and resources — from Cloud Practitioner to Professional and Specialty levels."
        />
        <meta property="og:title" content="AWS Education & Certifications" />
        <meta
          property="og:description"
          content="Structured learning paths, certification prep, and curated resources for AWS certifications."
        />
      </Helmet>

      <div className="page-shell flex-grow">
        <EducationHero
          title="AWS Education & Certifications"
          levels={['Business', 'Foundational', 'Associate', 'Professional', 'Specialty']}
        >
          Master Amazon Web Services with structured learning paths and official certifications,
          from Cloud Practitioner through Professional and Specialty levels.
        </EducationHero>

        <OfficialLinksSection links={OFFICIAL_LINKS} />

        <FeaturedCertSection
          featuredCert={featuredCert}
          certifications={certifications}
          allCerts={ALL_CERTS}
          today={carousel.today}
          hrefFor={certPage}
        />

        <CertificationCarouselSection
          asOf={DATA_AS_OF}
          source={DATA_SOURCE}
          filterLevels={FILTER_LEVELS}
          statusFilters={STATUS_FILTER}
          carousel={carousel}
          hrefFor={certPage}
        />

        <RetiringCertifications
          provider="aws"
          certifications={certifications}
          live={live}
          today={carousel.today}
          asOf={DATA_AS_OF}
          className="mb-16"
        />

        <PageSection
          title="AWS microcredentials"
          lead="Proctored, hands-on assessments in live AWS environments: proof of real-world skill beyond multiple-choice exams."
          className="mb-16"
        >
          <div className="hub-cards hub-cards-guide">
            {MICROCREDENTIALS.map((item) => (
              <Link
                key={item.slug}
                to={`/aws/education/microcredentials/${item.slug}`}
                className="hub-card hub-card-guide"
              >
                <h3 className="type-card-title">{item.title}</h3>
                <p>{item.description}</p>
                <span className="hub-card-parts">{item.tag}, 90 minutes, proctored lab</span>
              </Link>
            ))}
          </div>
        </PageSection>

        <LearningPathsSection paths={learningPaths} issuer="AWS" />

        <LearningResourcesSection resources={resources} />
      </div>
    </>
  );
}
