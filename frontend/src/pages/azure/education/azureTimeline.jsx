/**
 * When Azure's certifications and Applied Skills arrive and end: the status
 * badge a card carries, and the lifecycle calendar, one column a month.
 */
import React, { useEffect, useRef } from 'react';
import { DATA_AS_OF, certifications } from '@/data/azure/certifications';
import PageSection from '@/components/shared/PageSection';
import { daysUntil, formatIsoDate, isPastDate, useToday } from '@/lib/certStatus';

// A bare YYYY-MM-DD parsed with `new Date(iso)` is UTC midnight, and
// formatting that in a zone west of Greenwich printed the previous day — so
// "Jun 30, 2026" read "Jun 29, 2026" for a viewer in Chicago. formatIsoDate
// formats the calendar day itself.
export const formatDate = formatIsoDate;

const CODE_BY_SLUG = new Map(certifications.map((c) => [c.slug, c.code]));

const BADGE =
  'inline-flex flex-wrap items-center gap-x-1 rounded-sm px-2 py-0.5 text-sm font-semibold';

/**
 * `status` is the DERIVED status (see lib/certStatus.js), never the stored
 * field: until 2026-09-09 this badge printed "BETA · ends Jun 30, 2026" and
 * "Expiring Soon" for exams already gone, because the stored field had not
 * been touched since April (#461).
 */
export function StatusBadge({
  status,
  expiryDate,
  betaEndDate,
  replacedBy,
  today,
  className = '',
}) {
  const next = replacedBy ? CODE_BY_SLUG.get(replacedBy) : null;
  if (status === 'retired') {
    const words = [
      ['Retired', expiryDate && formatDate(expiryDate)].filter(Boolean).join(' '),
      next && `now ${next}`,
    ];
    return (
      <span className={`${BADGE} bg-mid text-ink ${className}`}>
        {words.filter(Boolean).join(', ')}
      </span>
    );
  }
  if (status === 'beta') {
    return (
      <span className={`${BADGE} bg-soft text-on-soft ${className}`}>
        {['In beta', betaEndDate && `ends ${formatDate(betaEndDate)}`].filter(Boolean).join(', ')}
      </span>
    );
  }
  if (status === 'expiring') {
    const days = expiryDate ? daysUntil(expiryDate, today) : null;
    const words = [
      days > 0 ? `Ends in ${days} ${days === 1 ? 'day' : 'days'}` : 'Ending soon',
      next && `then ${next}`,
    ];
    return (
      <span className={`${BADGE} bg-warn-soft text-warn ${className}`}>
        {words.filter(Boolean).join(', ')}
      </span>
    );
  }
  return null;
}

// ── The calendar ─────────────────────────────────────────────────────────────
// Dates are compared as `YYYY-MM-DD` text, so the months and what counts as
// past are the same for every viewer and on the build runner.

const KINDS = {
  beta_launch: { label: 'Beta opens', look: 'bg-soft text-on-soft' },
  ga_launch: { label: 'Goes live', look: 'bg-ok-soft text-ok' },
  retirement: { label: 'Ends', look: 'bg-warn-soft text-warn' },
  update: { label: 'Changes', look: 'bg-mid text-ink' },
};

const kindOf = (type) =>
  KINDS[type === 'applied_skill_retirement' ? 'retirement' : type] ?? KINDS.update;

/** The events by month, in order; a month with none is left out. */
function byMonth(events) {
  const months = new Map();
  for (const event of [...events].sort((a, b) => a.date.localeCompare(b.date))) {
    const month = event.date.slice(0, 7);
    months.set(month, [...(months.get(month) ?? []), event]);
  }
  return [...months];
}

function monthName(month) {
  return new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function LifecycleEvent({ event, today }) {
  const past = isPastDate(event.date, today);
  const kind = kindOf(event.type);
  return (
    <li
      data-event-id={event.id}
      data-past={past ? 'true' : 'false'}
      className="border-b px-4 py-4 last:border-b-0"
    >
      <span
        className={`inline-block rounded-sm px-2 py-0.5 text-sm font-semibold ${past ? 'bg-mid text-ink-2' : kind.look}`}
      >
        {past ? `${kind.label}, past` : kind.label}
      </span>
      <b className="mt-2 block font-semibold text-ink">{event.title}</b>
      <span className="mt-1 block text-sm text-ink-2">{event.description}</span>
      <time dateTime={event.date} className="mt-2 block text-sm font-semibold text-ink">
        {formatDate(event.date)}
      </time>
    </li>
  );
}

export function HorizontalTimeline({ events }) {
  const scroller = useRef(null);
  // The catalogue date while pre-rendering and hydrating, the real date after;
  // called before any early return so the hook order is stable. See lib/certStatus.js.
  const today = useToday(DATA_AS_OF);
  const months = byMonth(events);
  const liveCount = events.filter((event) => event.live).length;
  const thisMonth = today.slice(0, 7);
  const next = months.findIndex(([month]) => month >= thisMonth);

  // Start at the month that is on, not at the oldest one. Only the box moves.
  useEffect(() => {
    const box = scroller.current;
    const column = box?.children[next];
    if (column) box.scrollLeft = column.offsetLeft - box.offsetLeft;
  }, [next]);

  if (!months.length) return null;

  return (
    <PageSection
      title="What is coming and going"
      className="mb-16"
      lead={
        <>
          Beta launches, live dates and last days, checked against{' '}
          <a
            href="https://learn.microsoft.com/en-us/credentials/support/credential-retirement"
            target="_blank"
            rel="noopener noreferrer"
            className="text-link underline decoration-1 underline-offset-4"
          >
            Microsoft Learn
          </a>{' '}
          on {formatDate(DATA_AS_OF)}.
          {liveCount > 0 && (
            <>
              {' '}
              Plus {liveCount} from the{' '}
              <a
                href="https://techcommunity.microsoft.com/category/skills-hub/blog/skills-hub-blog"
                target="_blank"
                rel="noopener noreferrer"
                className="text-link underline decoration-1 underline-offset-4"
              >
                Microsoft Skills Hub blog
              </a>
              , as last read.
            </>
          )}
        </>
      }
    >
      {/* Scrolls sideways and holds nothing focusable, so it takes Tab
          itself and the arrow keys can scroll it (#2029). */}
      <div
        ref={scroller}
        role="region"
        aria-label="Certification timeline"
        tabIndex={0}
        className="flex items-start gap-4 overflow-x-auto pb-4"
      >
        {months.map(([month, items]) => (
          <section
            key={month}
            className={`w-72 shrink-0 overflow-hidden rounded-xl border bg-card ${month === thisMonth ? 'border-tone' : ''}`}
          >
            <h3
              className={`type-card-title m-0 px-4 py-3 ${month === thisMonth ? 'bg-soft text-on-soft' : 'bg-low text-ink'}`}
            >
              {monthName(month)}
            </h3>
            <ul className="m-0 list-none p-0">
              {items.map((event) => (
                <LifecycleEvent key={event.id} event={event} today={today} />
              ))}
            </ul>
          </section>
        ))}
      </div>
    </PageSection>
  );
}
