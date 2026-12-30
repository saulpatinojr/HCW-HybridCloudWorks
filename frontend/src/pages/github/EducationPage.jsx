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
import { DATA_AS_OF, DATA_SOURCE, certifications as catalogue } from '@/data/github/certifications';

// ── Constants ────────────────────────────────────────────────────────────────

const FILTER_LEVELS = ['All', 'Foundations', 'Associate', 'Professional'];
const STATUS_FILTER = ['All', 'Active'];
const VISIBLE_COUNT = 4;

/** The hub's own link to the issuer's full catalogue, under the featured credential. */
const ALL_CERTS = {
  href: 'https://examregistration.github.com/overview',
  label: 'All GitHub certifications',
};

/** The "Getting Started" card beside the catalogue: where a newcomer begins. */
const GETTING_STARTED = {
  text: 'New to GitHub certifications? Start with GH-100 (Foundations) to build core Git and GitHub skills before tackling Actions or Advanced Security.',
  href: 'https://examregistration.github.com/overview',
  label: 'Start with GH-100',
};

// ── Data ─────────────────────────────────────────────────────────────────────

const learningPaths = [
  {
    id: 0,
    certCode: 'GH-900',
    title: 'GitHub Foundations Path',
    level: 'Beginner',
    hours: 20,
    description:
      'Build Git and GitHub fluency from the ground up — covering repositories, branching strategies, pull requests, and project management.',
    modules: [
      { title: 'Git Fundamentals' },
      { title: 'Repositories & Branching' },
      { title: 'Pull Requests & Code Review' },
      { title: 'GitHub Projects' },
    ],
    certUrl: 'https://examregistration.github.com/overview',
  },
  {
    id: 1,
    certCode: 'GH-200',
    title: 'Actions & CI/CD Path',
    level: 'Intermediate',
    hours: 30,
    description:
      'Automate software workflows with GitHub Actions — from basic pipelines to reusable workflows and security best practices.',
    modules: [
      { title: 'Workflow Syntax' },
      { title: 'Runners & Environments' },
      { title: 'Reusable Workflows' },
      { title: 'Security in Actions' },
    ],
    certUrl: 'https://examregistration.github.com/overview',
  },
  {
    id: 2,
    certCode: 'GH-500',
    title: 'Advanced Security Path',
    level: 'Advanced',
    hours: 40,
    description:
      'Secure your software supply chain with CodeQL code scanning, secret scanning, Dependabot alerts, and SBOM generation.',
    modules: [
      { title: 'Code Scanning with CodeQL' },
      { title: 'Secret Scanning' },
      { title: 'Dependabot Alerts' },
      { title: 'SBOM & Supply Chain' },
    ],
    certUrl: 'https://examregistration.github.com/overview',
  },
];

const resources = [
  {
    id: 'github-skills',
    title: 'GitHub Skills',
    description:
      'Learn how to use GitHub with interactive, hands-on courses built directly in GitHub repositories.',
    type: 'Learning Platform',
    icon: 'school',
    url: 'https://skills.github.com/',
  },
  {
    id: 'github-docs',
    title: 'GitHub Docs',
    description:
      'Official documentation for every GitHub feature — from Actions workflows to Advanced Security configuration.',
    type: 'Documentation',
    icon: 'description',
    url: 'https://docs.github.com/',
  },
  {
    id: 'github-universe',
    title: 'GitHub Universe Videos',
    description:
      'On-demand sessions from GitHub Universe covering AI, security, CI/CD, and developer productivity.',
    type: 'Video',
    icon: 'play_circle',
    url: 'https://githubuniverse.com/',
  },
  {
    id: 'github-learning-lab',
    title: 'GitHub Learning Lab',
    description:
      'Self-paced learning experiences that teach GitHub skills through bot-guided interactive exercises.',
    type: 'Labs',
    icon: 'science',
    url: 'https://skills.github.com/',
  },
  {
    id: 'practice-tests',
    title: 'Practice Tests',
    description:
      'Third-party practice tests for GitHub certifications covering exam objectives across all certification tracks.',
    type: 'Practice Exams',
    icon: 'checklist',
    url: 'https://examregistration.github.com/overview',
  },
  {
    id: 'github-blog',
    title: 'GitHub Blog',
    description:
      'Product announcements, engineering deep dives, and best practices from the GitHub team.',
    type: 'Blog',
    icon: 'article',
    url: 'https://github.blog/',
  },
];

/** The two big links to the issuer's own sites, near the top of the page. */
const OFFICIAL_LINKS = [
  {
    href: 'https://skills.github.com/',
    icon: 'workspace_premium',
    title: 'GitHub Skills',
    address: 'skills.github.com',
    text: 'Learn GitHub hands-on through interactive, project-based courses that run directly inside GitHub repositories — no setup required.',
  },
  {
    href: 'https://examregistration.github.com/',
    icon: 'construction',
    title: 'GitHub Certification Portal',
    address: 'examregistration.github.com',
    text: 'Register for GitHub certification exams, view available certifications, and access your exam history and digital badges after passing.',
  },
];

// ── Page ─────────────────────────────────────────────────────────────────────

export default function GitHubEducationPage() {
  const { certifications, live } = useCertRetirements('github', catalogue);
  const carousel = useCertificationCarousel(certifications, {
    visibleCount: VISIBLE_COUNT,
    asOf: DATA_AS_OF,
  });

  const featuredCert = certifications.find((c) => c.featured);

  return (
    <>
      <Helmet>
        <title>GitHub Skills &amp; Certifications | HCW</title>
        <meta
          name="description"
          content="GitHub certification prep, learning paths, and resources — covering Foundations, Actions, Copilot, Advanced Security, and Administration."
        />
        <meta property="og:title" content="GitHub Skills & Certifications" />
        <meta
          property="og:description"
          content="Structured learning paths, certification prep, and curated resources for GitHub certifications."
        />
      </Helmet>

      <div className="page-shell flex-grow">
        <EducationHero
          title="GitHub Skills & Certifications"
          levels={['Foundations', 'Associate', 'Professional']}
        >
          Validate your GitHub expertise with official certifications covering foundations, CI/CD
          automation, GitHub Copilot, advanced security, and enterprise administration.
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
          provider="github"
          certifications={certifications}
          live={live}
          today={carousel.today}
          asOf={DATA_AS_OF}
          className="mb-16"
        />

        <LearningPathsSection paths={learningPaths} issuer="GitHub" />

        <LearningResourcesSection resources={resources} />
      </div>
    </>
  );
}
