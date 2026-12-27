import React, { Suspense, memo } from 'react';
import { useParams, Link } from 'react-router';
import { Helmet } from 'react-helmet-async';
import { getProviderPath, routes } from '@/lib/routeFactory';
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
import EpisodePlaylist from '@/components/education/EpisodePlaylist';
import { outlineKeyFor, DATA_AS_OF as GUIDES_AS_OF } from '@/data/azure/study-guides/index.js';
import { useStudyGuideOutline } from '@/lib/studyGuideOutline';
import { DATA_AS_OF, certifications } from '@/data/azure/certifications';
import { deriveStatus, formatIsoDate, useToday } from '@/lib/certStatus';

// ── Presentation ────────────────────────────────────────────────────────────
//
// The certification data itself is the shared catalogue in
// data/azure/certifications.js — the same array the landing page links from.
// Until 2026-09-09 this file carried its own 15-entry copy, so 86 of the
// landing page's links opened "Certification Not Found" (#461 item 2).

/** The words on the sidebar's three buttons. */
const SIDEBAR_LABELS = {
  learn: 'View on Microsoft Learn',
  guide: 'Official Study Guide',
  practice: 'Free Practice Assessment',
};

const formatDate = formatIsoDate;

/**
 * The one line a reader must not miss: retired, retiring, or beta — derived
 * from the dates so it cannot outlive them. Nothing for an active exam.
 */
function StatusNotice({ status, cert, replacement }) {
  if (status === 'active') return null;
  let text;
  if (status === 'retired') {
    text = cert.expiryDate
      ? `Retired by Microsoft on ${formatDate(cert.expiryDate)}. It can no longer be scheduled.`
      : 'Withdrawn by Microsoft. It can no longer be scheduled.';
  } else if (status === 'expiring') {
    text = `Retires on ${formatDate(cert.expiryDate)}. Schedule it before then or plan for the replacement.`;
  } else {
    text = cert.betaEndDate
      ? `Beta exam — the beta period ends ${formatDate(cert.betaEndDate)}.`
      : 'Beta exam — scores are released after the beta period closes.';
  }
  return (
    <div
      role="status"
      data-testid="cert-status-notice"
      data-status={status}
      className={`mt-4 flex flex-wrap items-center gap-2 rounded-lg px-4 py-3 ${status === 'expiring' ? 'bg-warn-soft text-warn' : 'bg-card text-ink'}`}
    >
      <span className="font-semibold capitalize">{status}.</span>
      <span>{text}</span>
      {replacement && (
        <Link
          to={getProviderPath('azure', `education/${replacement.slug}`)}
          className="font-semibold underline decoration-1 underline-offset-4"
        >
          Replaced by {replacement.code}: {replacement.title.replace(/Microsoft\s+/i, '')}
        </Link>
      )}
    </div>
  );
}

/**
 * The official study guide's "Skills measured" outline, area by area, each
 * deep-linked to its heading on Microsoft Learn (#498).
 *
 * LOADED PER EXAM, AND HYDRATION MUST NOT NOTICE (#500). The outline is in the
 * prerendered HTML, but its module is fetched on demand
 * (src/lib/studyGuideOutline.js), so on the hydrating render it is not there
 * yet. Rendering "no outline" then would be a hydration mismatch: React throws
 * the server markup away and client-renders — the class of bug certStatus.js's
 * `useToday` exists to prevent. So:
 *
 *   1. SkillsMeasuredOutline SUSPENDS instead of rendering nothing. Inside a
 *      <Suspense> boundary, a component that suspends during hydration leaves
 *      the boundary dehydrated: React keeps the server HTML on screen, as-is,
 *      and hydrates that boundary when the module lands. No mismatch and no
 *      flash — the outline is visible from first paint.
 *   2. The boundary lives in a memo component whose only prop is a string.
 *      A dehydrated boundary that receives NEW PROPS before it has hydrated
 *      cannot be hydrated any more; React falls back to client-rendering it,
 *      which deletes the server HTML and shows the fallback. The page does
 *      re-render straight after hydration — `useToday` moves to the real date
 *      — and without memo that re-render would hand the boundary fresh
 *      element props and blank the outline until the chunk arrived. memo
 *      bails out on an unchanged key, so the boundary is never touched.
 *   3. The fallback is null, and only matters on a client-side navigation to
 *      an exam whose chunk has not loaded: the section appears when it does.
 *      The page renders this at all only for a key the index lists, so an
 *      exam without a guide renders nothing on the server and the client alike.
 *
 * Keyed by exam at the call site, so navigating between exams mounts a fresh
 * boundary rather than showing the previous exam's outline while the next loads.
 */
function SkillsMeasuredBoundary({ guideKey }) {
  return (
    <Suspense fallback={null}>
      <SkillsMeasuredOutline guideKey={guideKey} />
    </Suspense>
  );
}

const SkillsMeasured = memo(SkillsMeasuredBoundary);

const AREA_LINK = 'text-link underline decoration-1 underline-offset-4';

function SkillsMeasuredOutline({ guideKey }) {
  const outline = useStudyGuideOutline(guideKey);
  if (!outline) return null;
  return (
    <section className="rounded-xl border bg-card p-6" aria-labelledby="skills-measured-heading">
      <h2 id="skills-measured-heading" className="type-card-title m-0 text-ink">
        Skills measured
      </h2>
      <p className="mt-2 mb-4 text-ink-2">
        Microsoft&apos;s own objectives, in the order the exam presents them. Each area links to its
        section on Microsoft Learn. Checked {GUIDES_AS_OF} against the{' '}
        <a href={outline.sourceUrl} target="_blank" rel="noopener noreferrer" className={AREA_LINK}>
          official study guide
        </a>
        .
      </p>

      <ol className="m-0 list-none p-0">
        {outline.areas.map((area, i) => {
          const href = area.anchor ? `${outline.sourceUrl}#${area.anchor}` : outline.sourceUrl;
          const sections = area.sections.length
            ? area.sections
            : [{ title: null, objectives: area.objectives }];
          return (
            <li key={area.slug} className="border-t">
              <details open={i === 0} className="group">
                <summary className="flex min-h-12 cursor-pointer list-none items-center gap-3 py-3 select-none">
                  <span className="min-w-0 flex-1 font-semibold text-ink">{area.name}</span>
                  {area.weightLabel ? (
                    <span className="shrink-0 rounded-sm bg-soft px-2 py-0.5 text-sm font-semibold text-on-soft">
                      {area.weightLabel} of the exam
                    </span>
                  ) : null}
                  <span
                    className="material-symbols-outlined icon-20 text-ink-2 transition-transform group-open:rotate-180"
                    aria-hidden="true"
                  >
                    expand_more
                  </span>
                </summary>

                <div className="grid gap-4 pb-6">
                  {sections.map((section, s) => (
                    <div key={section.title || `flat-${s}`}>
                      {section.title ? (
                        <h3 className="m-0 mb-2 text-base font-semibold text-ink">
                          {section.title}
                        </h3>
                      ) : null}
                      <ul className="m-0 list-disc space-y-1 pl-6 text-ink-2 marker:text-tone">
                        {section.objectives.map((objective) => (
                          <li key={objective}>{objective}</li>
                        ))}
                      </ul>
                    </div>
                  ))}
                  <a
                    href={href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`inline-flex min-h-11 items-center self-start font-semibold ${AREA_LINK}`}
                  >
                    {area.anchor ? 'This area on Microsoft Learn' : 'On Microsoft Learn'}
                  </a>
                </div>
              </details>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

// ── Component ────────────────────────────────────────────────────────────────

export default function CertDetailPage() {
  const { certSlug } = useParams();
  const cert = certifications.find((c) => c.slug === certSlug);
  // DATA_AS_OF on the pre-rendered and hydrating render, the real date after
  // mount — before the early return, since hooks must run in the same order.
  const today = useToday(DATA_AS_OF);

  if (!cert) {
    return (
      <DetailNotFound
        heading="Certification Not Found"
        noun="certification"
        slug={certSlug}
        backTo={routes.education('azure')}
        backLabel="Back to Azure Education"
      />
    );
  }

  const status = deriveStatus(cert, today);
  const replacement = cert.replacedBy
    ? certifications.find((c) => c.slug === cert.replacedBy) || null
    : null;
  const nextCerts = certifications.filter((c) => cert.nextCerts?.includes(c.slug));
  // The official study guide's "Skills measured" outline, joined by the
  // guide URL rather than the exam code — applied-skills entries share
  // site-assigned codes, and a URL tail can only name one guide (#498).
  // Known synchronously from the index; the outline itself loads per exam.
  const outlineKey = outlineKeyFor(cert.studyGuideUrl);

  return (
    <>
      <Helmet>
        {/* One string child: react-helmet-async drops a title made of several
            JSX children, which is why every pre-rendered detail page had an
            empty <title> the first time these routes were built. */}
        <title>{`${cert.code}: ${cert.title} | Azure Education | HCW`}</title>
        <meta name="description" content={cert.description} />
        <meta property="og:title" content={`${cert.code}: ${cert.title}`} />
        <meta property="og:description" content={cert.longDescription} />
      </Helmet>

      <div className="page-shell flex-grow">
        <DetailHero
          backTo={routes.education('azure')}
          backLabel="Azure Education"
          kind={`${cert.code}, ${cert.level}`}
          title={cert.title}
          notice={<StatusNotice status={status} cert={cert} replacement={replacement} />}
          lead={cert.longDescription}
          figures={<HeroStats cert={cert} />}
          // The study podcast as a single player with its chapters (#498). It
          // renders nothing when no episode has approved audio, and then the
          // words simply take the full width.
          beside={
            <EpisodePlaylist
              // Keyed by exam so a route change REMOUNTS it. React Router
              // reuses this page's instance when only the slug changes, and a
              // playlist that survived that would carry the previous exam's
              // selected chapter — or an index past the new exam's last one —
              // into a page it was never on (Copilot review of 05b35783).
              key={`azure:${cert.code}`}
              platform="azure"
              examCode={cert.code}
              className="mt-6 lg:mt-0 lg:w-80 lg:shrink-0"
            />
          }
        />

        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <div className="grid min-w-0 gap-6">
            {/* Listen & Learn — renders nothing until an episode is approved. */}
            <ListenAndLearn
              platform="azure"
              examCode={cert.code}
              studyGuideUrl={cert.studyGuideUrl}
            />

            <DetailSection title="Topics covered">
              <TopicGrid topics={cert.topics} />
            </DetailSection>

            {/* Skills measured — the official study guide's outline, area by
                area, each deep-linked to its heading on Microsoft Learn (#498).
                Rendered only when an outline was parsed for this exam: the
                data ships with the site (src/data/azure/study-guides/, one
                module per exam, #500), so this is in the prerendered HTML, and
                an exam with no guide shows nothing rather than an empty
                heading. SkillsMeasured explains how it hydrates. */}
            {outlineKey && <SkillsMeasured key={outlineKey} guideKey={outlineKey} />}

            {/* Microsoft Learn Modules — only when the catalogue lists any; an
                empty section under a heading reads as broken. */}
            {cert.modules?.length > 0 && (
              <DetailSection title="Microsoft Learn modules">
                <NumberedModuleLinks modules={cert.modules} />
              </DetailSection>
            )}

            {cert.appliedSkills?.length > 0 && (
              <DetailSection title="Applied Skills that go with it">
                <p className="mt-0 mb-4 text-ink-2">
                  Scenario-based assessments that complement this certification with hands-on proof.
                </p>
                <ul className="m-0 list-none p-0">
                  {cert.appliedSkills.map((skill) => (
                    <li key={skill.code} className="border-t py-3">
                      <a
                        href={skill.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={AREA_LINK}
                      >
                        {skill.title}
                      </a>
                      <span className="block text-sm text-ink-2">{skill.code}</span>
                    </li>
                  ))}
                </ul>
              </DetailSection>
            )}

            {nextCerts.length > 0 && (
              <DetailSection title="What to study next">
                <NextCertLinks
                  certs={nextCerts}
                  hrefFor={(next) => getProviderPath('azure', `education/${next.slug}`)}
                  stripTitle={/Microsoft\s+/i}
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
                ['Microsoft Learn modules', cert.modules?.length || null],
                [
                  'Catalogue checked',
                  <time key="checked" dateTime={DATA_AS_OF}>
                    {formatDate(DATA_AS_OF)}
                  </time>,
                ],
              ]}
            />
          </aside>
        </div>
      </div>
    </>
  );
}
