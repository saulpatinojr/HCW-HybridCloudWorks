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
import {
  DATA_AS_OF,
  DATA_SOURCE,
  certifications as catalogue,
} from '@/data/terraform/certifications';

// ── Constants ────────────────────────────────────────────────────────────────

const FILTER_LEVELS = ['All', 'Associate', 'Advanced'];
const STATUS_FILTER = ['All', 'Active'];
const VISIBLE_COUNT = 4;

/** The hub's own link to the issuer's full catalogue, under the featured credential. */
const ALL_CERTS = {
  href: 'https://www.hashicorp.com/certification',
  label: 'All HashiCorp certifications',
};

/** The "Getting Started" card beside the catalogue: where a newcomer begins. */
const GETTING_STARTED = {
  text: 'New to HashiCorp? TA-003 (Terraform Associate) is the most widely adopted IaC certification and the ideal first HashiCorp exam.',
  href: 'https://developer.hashicorp.com/certifications/infrastructure-automation',
  label: 'Start with TA-003',
};

// ── Data ─────────────────────────────────────────────────────────────────────

const learningPaths = [
  {
    id: 0,
    certCode: 'TA-004',
    title: 'Terraform Associate Path',
    level: 'Intermediate',
    hours: 25,
    description:
      'Master Terraform fundamentals from HCL syntax through state management, modules, workspaces, and integrating Terraform into CI/CD pipelines.',
    modules: [
      { title: 'HCL Syntax & Basics' },
      { title: 'Providers & Resources' },
      { title: 'State Management' },
      { title: 'Modules & Workspaces' },
      { title: 'CI/CD with Terraform' },
    ],
    certUrl: 'https://developer.hashicorp.com/certifications/infrastructure-automation',
  },
  {
    id: 1,
    certCode: 'TA-004',
    title: 'Multi-Cloud IaC Path',
    level: 'Advanced',
    hours: 40,
    description:
      'Use Terraform to manage infrastructure across AWS, Azure, and Google Cloud with remote state backends and plans reviewed in pull requests before they apply.',
    modules: [
      { title: 'AWS Provider' },
      { title: 'AzureRM Provider' },
      { title: 'Google Provider' },
      { title: 'Remote State & Pull Request Reviews' },
    ],
    certUrl: 'https://developer.hashicorp.com/certifications/infrastructure-automation',
  },
  {
    id: 2,
    certCode: 'HCP-TF',
    title: 'HCP Terraform Enterprise Path',
    level: 'Advanced',
    hours: 35,
    description:
      'Operate Terraform at enterprise scale using HCP Terraform — covering VCS-driven workflows, Sentinel policy as code, drift detection, and run triggers.',
    modules: [
      { title: 'Team Workflows & VCS' },
      { title: 'Policy as Code (Sentinel)' },
      { title: 'Drift Detection' },
      { title: 'Run Triggers & Audit' },
    ],
    certUrl: 'https://developer.hashicorp.com/terraform/cloud-docs',
  },
];

const resources = [
  {
    id: 'hashicorp-developer',
    title: 'HashiCorp Developer Docs',
    description:
      'Official documentation for Terraform, Vault, Consul, Nomad, and all HashiCorp tools — tutorials, reference guides, and API docs.',
    type: 'Documentation',
    icon: 'description',
    url: 'https://developer.hashicorp.com/',
  },
  {
    id: 'hc-tutorials',
    title: 'HashiCorp Tutorials',
    description:
      'Hands-on step-by-step tutorials for every HashiCorp product hosted on HashiCorp Developer — formerly HashiCorp Learn.',
    type: 'Tutorials',
    icon: 'school',
    url: 'https://developer.hashicorp.com/tutorials',
  },
  {
    id: 'terraform-registry',
    title: 'Terraform Registry',
    description:
      'Browse 10,000+ providers and modules from HashiCorp and the community for every major cloud platform and service.',
    type: 'Registry',
    icon: 'inventory',
    url: 'https://registry.terraform.io/',
  },
  {
    id: 'hcp-terraform',
    title: 'HCP Terraform Free Tier',
    description:
      'HashiCorp Cloud Platform Terraform — remote state, team collaboration, and Sentinel policy as code, free for up to 500 resources.',
    type: 'Platform',
    icon: 'cloud',
    url: 'https://app.terraform.io/',
  },
  {
    id: 'tflint',
    title: 'TFLint',
    description:
      'A Terraform linter focused on detecting errors and enforcing best practices — supports AWS, Azure, and GCP provider rules.',
    type: 'Tool',
    icon: 'bug_report',
    url: 'https://github.com/terraform-linters/tflint',
  },
];

/** The two big links to the issuer's own sites, near the top of the page. */
const OFFICIAL_LINKS = [
  {
    href: 'https://developer.hashicorp.com/',
    icon: 'workspace_premium',
    title: 'HashiCorp Developer',
    address: 'developer.hashicorp.com',
    text: 'The official HashiCorp developer portal — tutorials, documentation, and certification prep for Terraform, Vault, and every HashiCorp tool.',
  },
  {
    href: 'https://www.hashicorp.com/certification',
    icon: 'construction',
    title: 'HashiCorp Certification',
    address: 'hashicorp.com/certification',
    text: 'View all HashiCorp certifications, register for exams, review exam objectives, and access study guides for the Terraform and Vault credentials.',
  },
];

// ── Page ─────────────────────────────────────────────────────────────────────

export default function TerraformEducationPage() {
  const { certifications, live } = useCertRetirements('terraform', catalogue);
  const carousel = useCertificationCarousel(certifications, {
    visibleCount: VISIBLE_COUNT,
    asOf: DATA_AS_OF,
  });

  const featuredCert = certifications.find((c) => c.featured);

  return (
    <>
      <Helmet>
        <title>Terraform &amp; HashiCorp Certifications | HCW</title>
        <meta
          name="description"
          content="HashiCorp Terraform and Vault certification prep — Associate and Advanced — with learning paths and IaC resources."
        />
        <meta property="og:title" content="Terraform & HashiCorp Certifications" />
        <meta
          property="og:description"
          content="Structured learning paths, certification prep, and curated resources for HashiCorp certifications."
        />
      </Helmet>

      <div className="page-shell flex-grow">
        <EducationHero
          title="Terraform & HashiCorp Certifications"
          levels={['Associate', 'Advanced']}
        >
          Master infrastructure as code and secrets management with HashiCorp certifications for
          Terraform and Vault: the Associate exams and the lab-based Advanced credentials.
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
          provider="terraform"
          certifications={certifications}
          live={live}
          today={carousel.today}
          asOf={DATA_AS_OF}
          className="mb-16"
        />

        <LearningPathsSection paths={learningPaths} issuer="HashiCorp Developer" />

        <LearningResourcesSection resources={resources} />
      </div>
    </>
  );
}
