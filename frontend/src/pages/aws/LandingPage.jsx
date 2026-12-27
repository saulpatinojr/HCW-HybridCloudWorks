import React from 'react';
import { routes } from '@/lib/routeFactory';
import AwsArt from '@/components/landing/art/AwsArt';
import ProviderLandingTemplate from '@/components/shared/ProviderLandingTemplate';
import {
  blueprintDesigns,
  certTracksSection,
  designsSection,
  episodesSection,
  frameworksSection,
} from '@/pages/shared/landing/LandingSections';
import { staticBlueprints } from './architecture-blueprints';

/** What two of the designs are made of, in more words than their own page's list gives. */
const DETAIL = {
  'Global Load Balancing': {
    text: 'Route 53 latency routing, CloudFront distributions, and ALB across regions with health-check failover and active-active traffic splitting.',
    tags: ['Route 53', 'CloudFront', 'ALB'],
  },
  'Serverless API': {
    text: 'API Gateway with Lambda authorizers, DynamoDB single-table design, WAF edge protection, and X-Ray distributed tracing.',
    tags: ['API Gateway', 'Lambda', 'DynamoDB'],
  },
};

const DESIGNS = blueprintDesigns('aws', staticBlueprints).map((design) => ({
  ...design,
  ...DETAIL[design.title],
}));

const FRAMEWORKS = [
  {
    name: 'AWS Well-Architected Framework',
    description:
      'Six pillars for building secure, reliable, efficient, cost-effective, sustainable AWS workloads.',
  },
  {
    name: 'AWS Cloud Adoption Framework',
    description:
      'Guidance for accelerating cloud adoption across six perspectives: Business, People, Governance, Platform, Security, Operations.',
  },
  {
    name: 'AWS Landing Zone Accelerator',
    description:
      'Automated, multi-account AWS environment setup with security and governance guardrails built in.',
  },
];

const CERTS = [
  {
    slug: 'clf-c02',
    code: 'CLF-C02',
    title: 'Cloud Practitioner',
    difficulty: 'Foundational',
    duration: '1 month',
    skills: ['Cloud Basics', 'Billing', 'Security'],
  },
  {
    slug: 'saa-c03',
    code: 'SAA-C03',
    title: 'Solutions Architect Associate',
    difficulty: 'Associate',
    duration: '3 months',
    skills: ['EC2', 'S3', 'VPC', 'IAM'],
  },
  {
    slug: 'sap-c02',
    code: 'SAP-C02',
    title: 'Solutions Architect Professional',
    difficulty: 'Professional',
    duration: '6 months',
    skills: ['Multi-Region', 'Hybrid', 'Cost'],
  },
  {
    slug: 'scs-c03',
    code: 'SCS-C03',
    title: 'Security Specialty',
    difficulty: 'Specialty',
    duration: '4 months',
    skills: ['IAM', 'KMS', 'GuardDuty'],
  },
];

export default function AWSLandingPage() {
  return (
    <ProviderLandingTemplate
      provider="aws"
      hero={{
        title: 'Architecture intelligence for AWS',
        description:
          'Master AWS with proven patterns for global load balancing, serverless architectures, and event-driven microservices — reference implementations that combine AWS best practices with real-world operational insight.',
        art: <AwsArt />,
        cta: { label: 'Explore Architectures', to: routes.architectureDesigns('aws') },
        stats: [
          { value: '6', label: 'WAF Pillars' },
          { value: '2', suffix: '+', label: 'Reference Designs' },
          { value: '4', label: 'Cert Tracks' },
        ],
      }}
      sections={[
        designsSection('aws', 'AWS reference architectures', DESIGNS, { columns: 3 }),
        frameworksSection('aws', FRAMEWORKS),
        episodesSection('aws', 'AWS podcasts'),
        certTracksSection('aws', {
          certs: CERTS,
          linkFor: (cert) => `/aws/education/${cert.slug}`,
        }),
      ]}
    />
  );
}
