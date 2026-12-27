/**
 * The whole "Browse Certifications" carousel of a certification hub: the
 * heading with its catalogue-freshness line, the filter row and card grid
 * (CertificationBrowser), and the pagination under them. The GCP, GitHub
 * and Terraform hubs each rendered this chrome from their own copy of the
 * same seventy lines around the shared browser (PR #841); the page now
 * holds the state through useCertificationCarousel and hands it here as
 * `carousel`.
 *
 * The pagination keeps the variable names `i`, `carouselPage` and
 * `totalPages` on purpose: education-a11y.test.js reads this source for the
 * exact `aria-label` and `aria-current` expressions.
 */
import React from 'react';
import CatalogueFreshness from '@/components/education/CatalogueFreshness';
import PageSection from '@/components/shared/PageSection';
import CertificationBrowser from '@/components/education/CertificationBrowser';

const PAGE_BUTTON_CLASS =
  'flex h-11 w-11 items-center justify-center rounded-btn bg-mid text-ink transition-colors hover:bg-high disabled:opacity-40';

// With more pages than this, their dots fit a computer's screen and no less; the
// arrows and the count beside them say the same.
const DOTS_THAT_FIT = 4;

/**
 * Previous, one dot per page, Next, and "n–m of total". Rendered only when
 * there is more than one page. Exported for the AWS, Azure and FinOps hubs,
 * which lay out their own carousels but share these controls.
 */
export function CarouselPagination({
  carouselPage,
  totalPages,
  visibleCount,
  filteredCount,
  onPageChange,
}) {
  return (
    <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
      <button
        onClick={() => onPageChange((p) => Math.max(0, p - 1))}
        disabled={carouselPage === 0}
        aria-label="Previous page"
        className={PAGE_BUTTON_CLASS}
      >
        <span className="material-symbols-outlined icon-20" aria-hidden="true">
          chevron_left
        </span>
      </button>
      <div className={totalPages > DOTS_THAT_FIT ? 'hidden gap-3 lg:flex' : 'flex gap-3'}>
        {Array.from({ length: totalPages }).map((_, i) => (
          <button
            key={i}
            onClick={() => onPageChange(i)}
            aria-label={`Page ${i + 1} of ${totalPages}`}
            aria-current={i === carouselPage ? 'true' : undefined}
            className="group flex h-6 min-w-6 items-center justify-center rounded-full pointer-coarse:min-h-11 pointer-coarse:min-w-11"
          >
            <span
              aria-hidden="true"
              className={`block h-2 rounded-full transition-all ${i === carouselPage ? 'w-6 bg-tone' : 'w-2 bg-high group-hover:bg-tone'}`}
            />
          </button>
        ))}
      </div>
      <button
        onClick={() => onPageChange((p) => Math.min(totalPages - 1, p + 1))}
        disabled={carouselPage === totalPages - 1}
        aria-label="Next page"
        className={PAGE_BUTTON_CLASS}
      >
        <span className="material-symbols-outlined icon-20" aria-hidden="true">
          chevron_right
        </span>
      </button>
      <span className="ml-2 text-sm text-ink-2">
        {carouselPage * visibleCount + 1}–
        {Math.min((carouselPage + 1) * visibleCount, filteredCount)} of {filteredCount}
      </span>
    </div>
  );
}

export default function CertificationCarouselSection({
  asOf,
  source,
  filterLevels,
  statusFilters,
  carousel,
  hrefFor,
}) {
  const {
    levelFilter,
    statusFilter,
    carouselPage,
    setCarouselPage,
    today,
    filteredCerts,
    visibleCerts,
    totalPages,
    visibleCount,
    handleLevelFilter,
    handleStatusFilter,
  } = carousel;
  return (
    <PageSection title="Browse certifications" className="mb-16">
      <CatalogueFreshness asOf={asOf} source={source} className="mb-6" />

      <CertificationBrowser
        filterLevels={filterLevels}
        statusFilters={statusFilters}
        levelFilter={levelFilter}
        statusFilter={statusFilter}
        onLevelFilter={handleLevelFilter}
        onStatusFilter={handleStatusFilter}
        certs={visibleCerts}
        today={today}
        hrefFor={hrefFor}
      />

      {totalPages > 1 && (
        <CarouselPagination
          carouselPage={carouselPage}
          totalPages={totalPages}
          visibleCount={visibleCount}
          filteredCount={filteredCerts.length}
          onPageChange={setCarouselPage}
        />
      )}
    </PageSection>
  );
}
