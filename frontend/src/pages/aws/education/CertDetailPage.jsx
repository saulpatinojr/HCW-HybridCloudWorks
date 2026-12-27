import React from 'react';
import { useParams } from 'react-router';
import { Helmet } from 'react-helmet-async';
import { getProviderPath, routes } from '@/lib/routeFactory';
import CertStatusBadge from '@/components/education/CertStatusBadge';
import { CertButton } from '@/components/education/CertButton';
import {
  CertSidebarLinks,
  DetailHero,
  DetailNotFound,
  DetailSection,
  FactsCard,
  HeroStats,
  NextCertLinks,
  NumberedModuleLinks,
  PrerequisitesCard,
  TopicGrid,
} from '@/components/education/CertDetailParts';
import ListenAndLearn from '@/components/education/ListenAndLearn';
import {
  DATA_AS_OF,
  certifications as ALL_CERTS,
  findCertificationBySlug,
} from '@/data/aws/certifications';
import { useToday } from '@/lib/certStatus';

/** The words on the sidebar's three buttons. */
const SIDEBAR_LABELS = {
  learn: 'View on AWS Certification',
  guide: 'Official Exam Guide',
  practice: 'Practice Questions',
};

// ── Component ────────────────────────────────────────────────────────────────

export default function AWSCertDetailPage() {
  const { certSlug } = useParams();
  const today = useToday(DATA_AS_OF);
  const cert = findCertificationBySlug(certSlug);

  if (!cert) {
    return (
      <DetailNotFound
        heading="Certification Not Found"
        noun="certification"
        slug={certSlug}
        backTo={routes.education('aws')}
        backLabel="Back to AWS Education"
      />
    );
  }

  const nextCerts = ALL_CERTS.filter((c) => cert.nextCerts?.includes(c.slug));

  return (
    <>
      <Helmet>
        <title>{`${cert.code}: ${cert.title} | AWS Education | HCW`}</title>
        <meta name="description" content={cert.description} />
        <meta property="og:title" content={`${cert.code}: ${cert.title}`} />
        <meta property="og:description" content={cert.longDescription} />
      </Helmet>

      <div className="page-shell flex-grow">
        <DetailHero
          backTo={routes.education('aws')}
          backLabel="AWS Education"
          kind={
            <>
              {cert.code}, {cert.level}
              <CertStatusBadge cert={cert} today={today} />
            </>
          }
          title={cert.title}
          lead={cert.longDescription}
          figures={<HeroStats cert={cert} />}
        />

        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <div className="grid min-w-0 gap-6">
            {/* Listen & Learn — renders nothing until an episode is approved,
                the same gate the Azure detail page uses (#461 item 10). */}
            <ListenAndLearn
              platform="aws"
              examCode={cert.code}
              studyGuideUrl={cert.studyGuideUrl}
            />

            <DetailSection title="Topics covered">
              <TopicGrid topics={cert.topics} />
            </DetailSection>

            {/* Skill Builder Modules — a newly announced exam version has none yet */}
            {cert.modules.length > 0 && (
              <DetailSection title="AWS Skill Builder modules">
                <NumberedModuleLinks modules={cert.modules} />
              </DetailSection>
            )}

            {cert.microcredentialUrl && (
              <DetailSection title="AWS microcredentials">
                <p className="mt-0 mb-6 text-ink-2">
                  Focused, skill-specific credentials on Skill Builder that complement this
                  certification with hands-on proof of competency.
                </p>
                <CertButton href={cert.microcredentialUrl} look="quiet">
                  Browse related microcredentials
                </CertButton>
              </DetailSection>
            )}

            {nextCerts.length > 0 && (
              <DetailSection title="What to study next">
                <NextCertLinks
                  certs={nextCerts}
                  hrefFor={(next) => getProviderPath('aws', `education/${next.slug}`)}
                  stripTitle={/AWS Certified\s+/i}
                />
              </DetailSection>
            )}
          </div>

          <aside className="grid gap-6">
            <CertSidebarLinks cert={cert} labels={SIDEBAR_LABELS} />
            <PrerequisitesCard text={cert.prerequisites} />
            <FactsCard
              title="At a glance"
              facts={[
                ['Exam code', cert.code],
                ['Level', cert.level],
                ['Skill Builder modules', cert.modules.length || null],
              ]}
            />
          </aside>
        </div>
      </div>
    </>
  );
}
