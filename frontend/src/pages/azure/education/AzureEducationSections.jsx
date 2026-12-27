/**
 * The sections of the Azure learning page. The page (../EducationPage.jsx)
 * owns the state and the data; each section draws one part of it with the
 * parts every learning page shares.
 */
import React from 'react';
import { Link } from 'react-router';
import { CertButton, OpenInNewIcon, certButtonClass } from '@/components/education/CertButton';
import { PassRateWithSource } from '@/components/education/CertDetailParts';
import { CarouselPagination } from '@/components/education/CertificationCarouselSection';
import FeaturedTopicList from '@/components/education/FeaturedTopicList';
import ResourceLink from '@/components/education/ResourceLink';
import FilterChips from '@/components/shared/FilterChips';
import PageIntro from '@/components/shared/PageIntro';
import PageSection from '@/components/shared/PageSection';
import { DATA_AS_OF, certifications, appliedSkills } from '@/data/azure/certifications';
import { sourcedPassRate } from '@/lib/certPassRate';
import { cn } from '@/lib/utils';
import { getProviderPath } from '@/lib/routeFactory';
import { OfficialLinksSection } from '@/pages/shared/education/EducationSections';
import { StatusBadge, formatDate } from './azureTimeline';

// ── Constants ────────────────────────────────────────────────────────────────

const FILTER_LEVELS = ['All', 'Fundamentals', 'Associate', 'Expert', 'Specialty'];

const STATUS_FILTER = ['All', 'Active', 'Beta', 'Expiring', 'Retired'];

export const VISIBLE_COUNT = 4;

const APPLIED_SKILL_AREAS = [
  'All',
  'AI',
  'AI Business',
  'Networking',
  'Security',
  'Storage',
  'Containers',
  'Data',
  'DevTools',
  'Operations',
];

/** A certification's own page on this site. */
const certPage = (cert) => `/azure/education/${cert.slug}`;

/** What the page is, and the day its catalogue was last checked. */
export function EducationHero() {
  return (
    <PageIntro
      title="Azure Education & Certifications"
      lead={
        <>
          Master Azure with structured learning paths, official certifications, and applied skills.
          Beta, retirement and replacement dates come from Microsoft Learn; this catalogue was last
          checked on{' '}
          <time dateTime={DATA_AS_OF} data-testid="data-as-of">
            {formatDate(DATA_AS_OF)}
          </time>
          .
        </>
      }
    />
  );
}

/** The two Microsoft posters: the certifications roadmap and Applied Skills. */
const POSTER_LINKS = [
  {
    href: 'https://aka.ms/CertificationsPoster',
    icon: 'workspace_premium',
    title: 'Microsoft Certifications Poster',
    address: 'aka.ms/CertificationsPoster',
    text: 'The official Microsoft Certifications roadmap: all role-based and specialty certifications in one poster, published by Microsoft.',
  },
  {
    href: 'https://go.microsoft.com/fwlink/?linkid=2321752',
    icon: 'construction',
    title: 'Applied Skills Poster',
    address: 'View Applied Skills Poster',
    text: 'Microsoft Applied Skills are scenario-based assessments that validate hands-on ability with specific Azure tasks. Complements certifications with practical proof.',
  },
];

export function PostersBanner() {
  return <OfficialLinksSection links={POSTER_LINKS} />;
}

/** One certification: the card opens its page here, the small link its page at Microsoft. */
function CertCard({ cert, today }) {
  return (
    <article className="hub-card hub-card-guide relative" data-status={cert.status}>
      <p className="m-0 mb-1 font-semibold text-ink-2">
        {cert.code}, {cert.level}
      </p>
      <StatusBadge
        status={cert.status}
        betaEndDate={cert.betaEndDate}
        expiryDate={cert.expiryDate}
        replacedBy={cert.replacedBy}
        today={today}
        className="mb-2 self-start"
      />
      <h3 className="type-card-title m-0">
        <Link
          to={certPage(cert)}
          className="text-ink no-underline hub-card-link hover:underline hover:decoration-1 hover:underline-offset-4"
        >
          {cert.title}
        </Link>
      </h3>
      <p className="mb-4 line-clamp-3">{cert.description}</p>
      <a
        href={cert.learnUrl}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`Open ${cert.code} on Microsoft Learn`}
        className="relative z-10 mt-auto inline-flex min-h-11 items-center gap-2 self-start text-sm font-semibold text-link underline decoration-1 underline-offset-4"
      >
        Microsoft Learn
        <OpenInNewIcon />
      </a>
    </article>
  );
}

/** The catalogue, a page of cards at a time. */
export function CertificationCarousel({
  carouselPage,
  filteredCerts,
  handleLevelFilter,
  handleStatusFilter,
  levelFilter,
  setCarouselPage,
  statusFilter,
  today,
  totalPages,
  visibleCerts,
}) {
  return (
    <PageSection title="Browse certifications" className="mb-16">
      <div className="mb-6 flex flex-wrap gap-x-8 gap-y-3">
        <FilterChips
          label="Level"
          options={FILTER_LEVELS}
          value={levelFilter}
          onChange={handleLevelFilter}
        />
        <FilterChips
          label="Status"
          options={STATUS_FILTER}
          value={statusFilter}
          onChange={handleStatusFilter}
        />
      </div>

      {visibleCerts.length === 0 ? (
        <p className="m-0 rounded-xl bg-low px-6 py-12 text-ink-2">
          No certifications match the selected filters.
        </p>
      ) : (
        <div className="hub-cards hub-cards-guide" data-columns="4">
          {visibleCerts.map((cert) => (
            <CertCard key={cert.id} cert={cert} today={today} />
          ))}
        </div>
      )}

      {totalPages > 1 && (
        <CarouselPagination
          carouselPage={carouselPage}
          totalPages={totalPages}
          visibleCount={VISIBLE_COUNT}
          filteredCount={filteredCerts.length}
          onPageChange={setCarouselPage}
        />
      )}
    </PageSection>
  );
}

function Figure({ name, children }) {
  return (
    <div>
      <dt className="text-sm text-ink-2">{name}</dt>
      <dd className="type-card-title m-0 text-ink">{children}</dd>
    </div>
  );
}

/** Where to start, beside the list of every certification. */
export function FeaturedCertSection({ certs, featuredCert }) {
  const passRate = featuredCert && sourcedPassRate(featuredCert);
  return (
    <section className="mb-16 grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
      {featuredCert && (
        <article className="rounded-xl border bg-card p-6 md:p-8">
          <p className="m-0 font-semibold text-ink-2">
            Start here, {featuredCert.code}, {featuredCert.level}
          </p>
          <h2 className="type-section-title mt-1 mb-0 text-ink">{featuredCert.title}</h2>
          <p className="type-lead mt-3 mb-6 text-ink-2">{featuredCert.longDescription}</p>
          <dl className="mb-6 flex flex-wrap gap-x-10 gap-y-3">
            <Figure name="Hours of study">{featuredCert.hours}</Figure>
            {passRate && (
              <Figure name="Average success rate">
                <PassRateWithSource passRate={passRate} />
              </Figure>
            )}
            <Figure name="Preparation">{featuredCert.prepTime}</Figure>
          </dl>
          <FeaturedTopicList topics={featuredCert.topics} />
          <div className="mt-8 flex flex-wrap gap-3">
            <Link to={certPage(featuredCert)} className={certButtonClass()}>
              Start preparing
            </Link>
            <CertButton href={featuredCert.learnUrl} look="quiet">
              View on Microsoft Learn
            </CertButton>
          </div>
        </article>
      )}

      <aside className="grid gap-6">
        <section className="rounded-xl border bg-card p-6">
          <h3 className="type-card-title m-0 mb-4 text-ink">All certifications</h3>
          <ul className="m-0 max-h-80 list-none overflow-y-auto p-0 pr-1">
            {certs.map((cert) => (
              <li key={cert.id} className="border-b last:border-b-0">
                <Link
                  to={certPage(cert)}
                  data-list-status={cert.status}
                  className="group block py-3 text-ink no-underline"
                >
                  <b className="block font-semibold group-hover:underline group-hover:decoration-1 group-hover:underline-offset-4">
                    {cert.title.replace(/Microsoft\s+/i, '')}
                  </b>
                  <span className="text-sm text-ink-2">
                    {cert.code}, {cert.level}
                    {cert.status === 'active' ? '' : `, ${cert.status}`}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>

        <section className="rounded-xl bg-soft p-6 text-on-soft">
          <h3 className="type-card-title m-0 text-on-soft">Getting started</h3>
          <p className="mt-2 mb-6">
            New to Azure? AZ-900 builds the foundation before any role-based certification.
          </p>
          <Link
            to={getProviderPath('azure', 'education/az-900')}
            className={certButtonClass({ wide: true })}
          >
            Start with AZ-900
          </Link>
        </section>
      </aside>
    </section>
  );
}

/** The Applied Skills that go with a path. */
function RelatedSkills({ codes }) {
  const skills = codes.map((code) => appliedSkills.find((s) => s.code === code)).filter(Boolean);
  if (skills.length === 0) return null;
  return (
    <>
      <h4 className="mt-8 mb-2 text-base font-semibold text-ink">Applied Skills that go with it</h4>
      <ul className="m-0 list-none p-0">
        {skills.map((skill) => (
          <li key={skill.code} className="border-b last:border-b-0">
            <a
              href={skill.learnUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="block py-3 text-link underline decoration-1 underline-offset-4"
            >
              {skill.title}
            </a>
          </li>
        ))}
      </ul>
    </>
  );
}

/** A drop-down of learning paths and the chosen one in full. */
export function AzureLearningPaths({
  learningPaths,
  selectedPath,
  selectedPathId,
  setSelectedPathId,
}) {
  const detail = selectedPath && certifications.find((cert) => cert.code === selectedPath.certCode);
  return (
    <PageSection
      title="Learning paths"
      className="mb-16"
      actions={
        <select
          aria-label="Learning path"
          value={selectedPathId}
          onChange={(e) => setSelectedPathId(Number(e.target.value))}
          className="h-12 max-w-full cursor-pointer rounded-md border border-input bg-card px-4 text-base text-ink"
        >
          {learningPaths.map((path) => (
            <option key={path.id} value={path.id}>
              {path.certCode}: {path.title}
            </option>
          ))}
        </select>
      }
    >
      {selectedPath && (
        <article className="grid gap-8 rounded-xl border bg-card p-6 md:p-8 lg:grid-cols-2 lg:gap-12">
          <div>
            <p className="m-0 font-semibold text-ink-2">
              {selectedPath.certCode}, {selectedPath.level}, {selectedPath.hours} hours
            </p>
            <h3 className="type-section-title mt-1 mb-0 text-ink">{selectedPath.title}</h3>
            <p className="type-lead mt-3 mb-8 text-ink-2">{selectedPath.description}</p>
            <div className="flex flex-wrap gap-3">
              <CertButton href={selectedPath.certUrl}>Open on Microsoft Learn</CertButton>
              {detail && (
                <Link to={certPage(detail)} className={certButtonClass({ look: 'quiet' })}>
                  About this certification
                </Link>
              )}
            </div>
            <RelatedSkills codes={selectedPath.relatedAppliedSkills} />
          </div>
          <div>
            <h4 className="m-0 mb-2 text-base font-semibold text-ink">Microsoft Learn modules</h4>
            <ol className="hub-path-steps">
              {selectedPath.modules.map((module) => (
                <li key={module.url}>
                  <a
                    href={module.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-link underline decoration-1 underline-offset-4"
                  >
                    {module.title}
                  </a>
                </li>
              ))}
            </ol>
          </div>
        </article>
      )}
    </PageSection>
  );
}

/** When an Applied Skill ended or will end, in words. */
function skillEnding(skill) {
  if (!skill.expiryDate) return null;
  return `${skill.status === 'retired' ? 'Retired' : 'Retires'} ${formatDate(skill.expiryDate)}`;
}

/** Every Applied Skill, three rows at first. */
export function AppliedSkillsLibrary({
  appliedSkillArea,
  appliedSkillsExpanded,
  filteredSkills,
  hasMoreAppliedSkills,
  setAppliedSkillArea,
  setAppliedSkillsExpanded,
  visibleAppliedSkills,
}) {
  return (
    <PageSection
      title="Applied Skills library"
      lead="Scenario-based assessments that show hands-on ability with one Azure task. They stand beside a certification as practical proof."
      className="mb-16"
    >
      <FilterChips
        label="Area"
        options={APPLIED_SKILL_AREAS}
        value={appliedSkillArea}
        onChange={(area) => {
          setAppliedSkillArea(area);
          setAppliedSkillsExpanded(false);
        }}
        className="mb-6"
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {visibleAppliedSkills.map((skill) => (
          <a
            key={skill.id}
            href={skill.learnUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="hub-card hub-card-guide"
          >
            <span className="mb-1 text-sm font-semibold text-ink-2">{skill.area}</span>
            <h3 className="type-card-title">{skill.title}</h3>
            <span className="hub-card-parts">
              {[skill.code, skillEnding(skill)].filter(Boolean).join(', ')}
            </span>
          </a>
        ))}
      </div>

      {hasMoreAppliedSkills && (
        <button
          type="button"
          onClick={() => setAppliedSkillsExpanded((expanded) => !expanded)}
          className={cn(certButtonClass({ look: 'quiet' }), 'mt-6')}
        >
          {appliedSkillsExpanded
            ? 'Show fewer Applied Skills'
            : `See all ${filteredSkills.length} Applied Skills`}
        </button>
      )}
    </PageSection>
  );
}

/** Where to learn more: Microsoft's own pages and this site's labs. */
export function AzureLearningResources({ resources }) {
  return (
    <PageSection title="Learning resources">
      <div className="hub-cards hub-cards-guide" data-columns="3">
        {resources.map((resource) => (
          <ResourceLink key={resource.id} resource={resource} className="hub-card hub-card-guide">
            <h3 className="type-card-title">{resource.title}</h3>
            <p>{resource.description}</p>
            <span className="hub-card-parts flex items-center gap-2">
              {[resource.highlight && 'New', resource.count].filter(Boolean).join(', ')}
              {!resource.to && <OpenInNewIcon />}
            </span>
          </ResourceLink>
        ))}
      </div>
    </PageSection>
  );
}
