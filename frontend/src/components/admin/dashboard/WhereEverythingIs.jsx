/**
 * Where everything is: one count for each place a piece can be, in the order
 * it moves, each opening the list it counts. Under it, the same pieces by
 * kind, because the places hold every kind together.
 *
 * WHAT A KIND'S NUMBER OPENS. It is every piece of that kind, in every place.
 * No list in Admin shows that set, so the link says how many wait for a review
 * and opens those, which is what the list then shows.
 */
import React from 'react';
import { Link } from 'react-router';
import { Loader2, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import RoleGate from '@/components/admin/RoleGate';
import { navItemById, satisfiesRole } from '@/config/adminNav';

const LINK = 'font-semibold text-link underline decoration-1 underline-offset-4';

/** `page` is the nav entry whose role the link needs; `to` names the exact list. */
export const PLACES = Object.freeze([
  {
    label: 'To review',
    count: 'queue',
    page: 'review-queue',
    to: '/admin/review-queue?status=needs_review',
  },
  { label: 'In the Editor', count: 'editor', page: 'editor', to: '/admin/editor' },
  { label: 'Ready to publish', count: 'publish', page: 'publish', to: '/admin/publish' },
  { label: 'Live', count: 'live', page: 'live-pages', to: '/admin/live-pages' },
  {
    label: 'Rejected',
    count: 'rejected',
    page: 'review-queue',
    to: '/admin/review-queue?status=rejected',
  },
]);

export const KINDS = Object.freeze([
  {
    label: 'Blogs',
    types: ['blog', 'news'],
    page: 'review-queue',
    to: '/admin/review-queue?contentType=blog&status=needs_review',
  },
  {
    label: 'Architecture',
    types: ['architecture'],
    page: 'review-queue',
    to: '/admin/review-queue?contentType=architecture&status=needs_review',
  },
  {
    label: 'Frameworks',
    types: ['framework'],
    page: 'frameworks',
    to: '/admin/frameworks?status=needs_review',
  },
  {
    label: 'Coder Corner',
    types: ['coder_corner'],
    page: 'coder-corner',
    to: '/admin/coder-corner?status=needs_review',
  },
]);

const canOpen = (role, page) => satisfiesRole(role, navItemById(page).minRole);

/** One place: its number over its name. A role that cannot open it sees it as plain text. */
function Place({ place, value, role }) {
  const inside = (
    <>
      <b className="block text-2xl leading-8 text-ink">{value}</b>
      <span className="text-ink-2">{place.label}</span>
    </>
  );
  const look = 'block h-full bg-card px-4 py-4 md:px-6';
  return (
    <li className="min-w-0">
      {canOpen(role, place.page) ? (
        <Link
          to={place.to}
          className={`${look} no-underline hover:bg-low`}
          aria-label={`${place.label}: ${value}`}
        >
          {inside}
        </Link>
      ) : (
        <div className={look}>{inside}</div>
      )}
    </li>
  );
}

/** "Blogs 12, 3 to review" for each kind, as one line that wraps. */
function ByKind({ byType, role }) {
  return (
    <ul aria-label="By kind" className="m-0 flex list-none flex-wrap gap-x-8 gap-y-2 p-0">
      {KINDS.map(({ label, types, page, to }) => {
        const sum = (bucket) => types.reduce((n, type) => n + byType[type][bucket], 0);
        const waiting = sum('needsReview');
        return (
          <li key={label} className="text-ink-2">
            <b className="text-ink">{label}</b> {sum('total')}
            {waiting > 0 && (
              <>
                ,{' '}
                {canOpen(role, page) ? (
                  <Link to={to} className={LINK} aria-label={`${waiting} to review in ${label}`}>
                    {waiting} to review
                  </Link>
                ) : (
                  `${waiting} to review`
                )}
              </>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export default function WhereEverythingIs({ counts, role, recounting, onRecount }) {
  return (
    <section aria-labelledby="home-places" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="home-places" className="type-section-title m-0 text-ink">
          Where everything is
        </h2>
        <div className="flex flex-wrap items-center gap-3">
          <RoleGate minRole="editor" reason="Recounting needs the editor role.">
            <Button
              variant="ghost"
              size="sm"
              onClick={onRecount}
              disabled={recounting}
              title="Counts every piece again. Use it when a number here looks wrong."
            >
              {recounting ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <RefreshCw className="mr-2 h-4 w-4" aria-hidden="true" />
              )}
              {recounting ? 'Counting…' : 'Count again'}
            </Button>
          </RoleGate>
          {canOpen(role, 'editor') && (
            <Link to="/admin/editor" className={LINK}>
              See every article
            </Link>
          )}
        </div>
      </div>
      <ul className="m-0 grid list-none grid-cols-2 gap-px overflow-hidden rounded-xl border bg-border p-0 md:grid-cols-5 [&>li:last-child]:col-span-2 md:[&>li:last-child]:col-span-1">
        {PLACES.map((place) => (
          <Place key={place.label} place={place} value={counts[place.count]} role={role} />
        ))}
      </ul>
      {counts.rejected > 0 && (
        <p className="m-0 text-sm text-ink-2">
          What you reject is deleted after about eight days. Until then you can bring it back.
        </p>
      )}
      <ByKind byType={counts.byType} role={role} />
    </section>
  );
}
