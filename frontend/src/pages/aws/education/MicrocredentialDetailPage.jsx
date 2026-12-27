import React from 'react';
import { useParams } from 'react-router';
import { Helmet } from 'react-helmet-async';
import { getProviderPath, routes } from '@/lib/routeFactory';
import { CertButton } from '@/components/education/CertButton';
import {
  DetailHero,
  DetailNotFound,
  DetailSection,
  FactsCard,
  NextCertLinks,
  TopicGrid,
} from '@/components/education/CertDetailParts';

// Exported so the pre-render step can write one page per microcredential
// (scripts/prerender-entry.jsx). Without a page on disk the URL would answer
// "not found" to a search engine, because the server no longer sends the app
// to every unknown path (#1613).
export const ALL_MICROCREDENTIALS = [
  {
    slug: 'aws-serverless-demonstrated',
    code: 'Serverless',
    title: 'AWS Serverless Demonstrated',
    tagline: 'Hands-on serverless proficiency credential from AWS Skill Builder.',
    description:
      'Validates your ability to configure and connect core AWS serverless services in real-world hands-on scenarios.',
    longDescription:
      'The AWS Serverless Demonstrated microcredential is a 90-minute proctored, hands-on assessment that validates your practical ability to build serverless applications on AWS. You will work in a live AWS environment to configure Lambda, deploy APIs with API Gateway, orchestrate workflows with Step Functions, and wire up event-driven architectures — proving real-world proficiency beyond multiple-choice exams.',
    topics: [
      'Lambda configuration & optimization',
      'REST API deployment with API Gateway',
      'Step Functions state machine orchestration',
      'Event-driven architecture patterns',
      'CI/CD pipelines for serverless apps',
    ],
    duration: '90 minutes',
    format: 'Proctored hands-on lab',
    relatedCerts: ['dva-c02', 'saa-c03'],
    skillBuilderUrl:
      'https://skillbuilder.aws/learn/XV3B4RGA8Q/aws-serverless-demonstrated/BYD5SH8R5C',
  },
  {
    slug: 'aws-agentic-ai-demonstrated',
    code: 'Agentic AI',
    title: 'AWS Agentic AI Demonstrated',
    tagline: 'Hands-on agentic AI proficiency credential from AWS Skill Builder.',
    description:
      'Validates your ability to develop and troubleshoot agentic AI solutions using Amazon Bedrock Agents.',
    longDescription:
      'The AWS Agentic AI Demonstrated microcredential is a 90-minute proctored, hands-on assessment that validates your practical ability to build, configure, and troubleshoot agentic AI applications using Amazon Bedrock. You will work in a live AWS environment to set up Bedrock Agents, connect knowledge bases, implement Guardrails, and integrate agents into a web application — proving real-world generative AI proficiency.',
    topics: [
      'Amazon Bedrock Agents configuration & deployment',
      'Knowledge bases setup and management',
      'Bedrock Guardrails implementation',
      'Web application integration with Bedrock Agents',
      'Troubleshooting AI agents and knowledge bases',
    ],
    duration: '90 minutes',
    format: 'Proctored hands-on lab',
    relatedCerts: ['aip-c01', 'aif-c01'],
    skillBuilderUrl:
      'https://skillbuilder.aws/learn/32Y249P272/aws-agentic-ai-demonstrated/TTAJ5WKYTS',
  },
  {
    slug: 'aws-incident-response-demonstrated',
    code: 'Incident Response',
    title: 'AWS Incident Response Demonstrated',
    tagline: 'Hands-on security incident response credential from AWS Skill Builder.',
    description:
      'Validates your ability to identify, contain, and remediate common AWS security incidents in real-world scenarios.',
    longDescription:
      'The AWS Incident Response Demonstrated microcredential is a 90-minute proctored, hands-on assessment that validates your practical ability to handle security incidents on AWS. You will work in a live AWS environment to detect active threats, apply containment procedures, and carry out remediation — proving hands-on security response skills that go beyond theoretical knowledge.',
    topics: [
      'Security incident identification & detection',
      'Containment procedures for AWS incidents',
      'Remediation and response strategies',
      'Threat analysis in live AWS environments',
      'Post-incident review and reporting',
    ],
    duration: '90 minutes',
    format: 'Proctored hands-on lab',
    relatedCerts: ['scs-c03'],
    skillBuilderUrl:
      'https://skillbuilder.aws/learn/UQWKF19DT7/aws-incident-response-demonstrated/VH96JY5RJZ',
  },
  {
    slug: 'aws-application-networking-demonstrated',
    code: 'App Networking',
    title: 'AWS Application Networking Demonstrated',
    tagline: 'Hands-on application networking proficiency credential from AWS Skill Builder.',
    description:
      'Validates your ability to configure application delivery, optimize performance, and implement modern application architectures on AWS.',
    longDescription:
      'The AWS Application Networking Demonstrated microcredential is a 90-minute proctored, hands-on assessment that validates your practical ability to design and configure application networking on AWS. You will work in a live AWS environment to configure load balancers, optimize application delivery performance, and implement networking patterns for modern microservices architectures.',
    topics: [
      'Application delivery & load balancing',
      'Performance optimization for AWS networking',
      'Modern application architecture patterns',
      'Networking for microservices',
      'AWS networking services configuration',
    ],
    duration: '90 minutes',
    format: 'Proctored hands-on lab',
    relatedCerts: ['ans-c01'],
    skillBuilderUrl: 'https://skillbuilder.aws/category/type/microcredentials',
  },
];

const CERT_META = {
  'dva-c02': { code: 'DVA-C02', title: 'AWS Certified Developer – Associate' },
  'saa-c03': { code: 'SAA-C03', title: 'AWS Certified Solutions Architect – Associate' },
  'aip-c01': { code: 'AIP-C01', title: 'AWS Certified Generative AI Developer – Professional' },
  'aif-c01': { code: 'AIF-C01', title: 'AWS Certified AI Practitioner' },
  'scs-c03': { code: 'SCS-C03', title: 'AWS Certified Security – Specialty' },
  'ans-c01': { code: 'ANS-C01', title: 'AWS Certified Advanced Networking – Specialty' },
};

/** How the assessment runs, in order. */
const WHAT_TO_EXPECT = [
  {
    title: 'Live AWS environment',
    body: 'You work inside a real AWS sandbox account, not a simulation. Every action you take is against live AWS services.',
  },
  {
    title: 'Scenario-based tasks',
    body: 'You receive a real-world scenario and a set of tasks to complete. There are no multiple-choice questions.',
  },
  {
    title: 'Automated scoring',
    body: 'Your environment is evaluated automatically against expected outcomes. Results are available immediately after submission.',
  },
  {
    title: 'Digital badge',
    body: 'Earners receive a verifiable digital badge from AWS that can be shared on LinkedIn and other professional networks.',
  },
];

export default function MicrocredentialDetailPage() {
  const { mcSlug } = useParams();
  const mc = ALL_MICROCREDENTIALS.find((m) => m.slug === mcSlug);

  if (!mc) {
    return (
      <DetailNotFound
        heading="Microcredential Not Found"
        noun="microcredential"
        slug={mcSlug}
        backTo={routes.education('aws')}
        backLabel="Back to AWS Education"
      />
    );
  }

  const relatedCerts = mc.relatedCerts.map((slug) => CERT_META[slug]).filter(Boolean);

  return (
    <>
      <Helmet>
        <title>{`${mc.title} | AWS Microcredentials | HCW`}</title>
        <meta name="description" content={mc.description} />
        <meta property="og:title" content={mc.title} />
        <meta property="og:description" content={mc.longDescription} />
      </Helmet>

      <div className="page-shell flex-grow">
        <DetailHero
          backTo={routes.education('aws')}
          backLabel="AWS Education"
          kind="Microcredential, hands-on assessment"
          title={mc.title}
          lead={mc.longDescription}
        />

        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <div className="grid min-w-0 gap-6">
            <DetailSection title="Skills validated">
              <TopicGrid topics={mc.topics} />
            </DetailSection>

            <DetailSection title="What to expect">
              <ol className="hub-path-steps">
                {WHAT_TO_EXPECT.map(({ title, body }) => (
                  <li key={title}>
                    <span>
                      <b className="block font-semibold text-ink">{title}</b>
                      <span className="text-ink-2">{body}</span>
                    </span>
                  </li>
                ))}
              </ol>
            </DetailSection>

            {relatedCerts.length > 0 && (
              <DetailSection title="Related certifications">
                <NextCertLinks
                  certs={relatedCerts}
                  hrefFor={(cert) => getProviderPath('aws', `education/${cert.code.toLowerCase()}`)}
                  stripTitle={/AWS Certified\s+/i}
                />
              </DetailSection>
            )}
          </div>

          <aside className="grid gap-6">
            <div className="grid gap-3 rounded-xl border bg-card p-6">
              <CertButton href={mc.skillBuilderUrl} wide>
                Earn on AWS Skill Builder
              </CertButton>
              <CertButton
                href="https://skillbuilder.aws/category/type/microcredentials"
                look="quiet"
                wide
              >
                Browse all microcredentials
              </CertButton>
            </div>
            <FactsCard
              title="At a glance"
              facts={[
                ['Format', mc.format],
                ['Duration', mc.duration],
                ['Proctored', 'Yes'],
                ['Platform', 'AWS Skill Builder'],
                ['Badge', 'Digital, verifiable'],
              ]}
            />
          </aside>
        </div>
      </div>
    </>
  );
}
