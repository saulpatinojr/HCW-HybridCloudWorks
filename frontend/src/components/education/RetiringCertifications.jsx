/**
 * The certifications a provider is retiring, on its Learn page: which one,
 * its last day, how long that is, and the provider's own page that says so.
 *
 * The section is always there, also when nothing is retiring, because "none
 * announced" is what a reader came to find out. Under the list it says how
 * this provider announces retirements and when its pages were last read, so
 * that an empty list from a provider that keeps no list is not taken for a
 * promise.
 *
 * `today` comes from the page (useToday), never from the clock here: see
 * CertStatusBadge.jsx.
 */
import React from 'react';
import PageSection from '@/components/shared/PageSection';
import { daysUntil, formatIsoDate } from '@/lib/certStatus';
import {
  RETIREMENT_SOURCES,
  daysLeftWords,
  otherDayWords,
  retiringCertifications,
} from '@/lib/certRetirements';

const LINK_CLASS = 'underline underline-offset-4 hover:text-foreground';

/** One certification that is retiring. */
function RetiringRow({ cert, daysLeft }) {
  const { code, name, retiresOn, inEnglish, url, replacement } = cert;
  const otherDay = otherDayWords(cert.otherDay);
  return (
    <li className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 px-6 py-4">
      <div className="min-w-0 grow basis-80">
        <h3 className="m-0 text-base font-semibold text-ink">
          {name}
          {code && !name.includes(code) ? ` (${code})` : null}
        </h3>
        <p className="mt-1 mb-0 text-sm text-ink-2">
          {replacement ? `Replaced by ${replacement}. ` : null}
          <a href={url} target="_blank" rel="noopener noreferrer" className={LINK_CLASS}>
            Read it on the provider’s page{' '}
            <span className="sr-only">for {code || name} (opens in a new tab)</span>
          </a>
        </p>
        {otherDay ? (
          <p className="mt-1 mb-0 text-sm text-ink-2">
            The provider’s page gives another last day too: {otherDay}. Check with the provider
            before you book.
          </p>
        ) : null}
      </div>
      <p className="m-0 text-ink">
        Last day to take it{inEnglish ? ' in English' : ''}:{' '}
        <time dateTime={retiresOn}>{formatIsoDate(retiresOn)}</time>
        {daysLeft === null ? null : `, ${daysLeftWords(daysLeft)}`}
      </p>
    </li>
  );
}

/** How far to trust the list: how this provider announces, when it was read, and what could not be. */
function SourceNote({ source, checkedOn, unread }) {
  return (
    <p className="mt-4 mb-0 text-sm text-ink-2">
      {source.words}{' '}
      {source.url ? (
        <>
          <a href={source.url} target="_blank" rel="noopener noreferrer" className={LINK_CLASS}>
            {source.label}
          </a>
          .{' '}
        </>
      ) : null}
      {checkedOn ? (
        <>
          Last read on <time dateTime={checkedOn}>{formatIsoDate(checkedOn)}</time>.
        </>
      ) : null}
      {unread > 0
        ? ` ${unread === 1 ? 'One page' : `${unread} pages`} could not be read the last time.`
        : null}
    </p>
  );
}

/**
 * @param {object} props
 * @param {string} props.provider a key of RETIREMENT_SOURCES
 * @param {object[]} props.certifications the catalogue, from useCertRetirements
 * @param {object|null} props.live the server's answer, from useCertRetirements
 * @param {string} props.today `YYYY-MM-DD`
 * @param {string} props.asOf the day the catalogue was checked, said while there is no answer
 * @param {string} [props.className]
 */
export default function RetiringCertifications({
  provider,
  certifications,
  live,
  today,
  asOf,
  className = '',
}) {
  const retiring = retiringCertifications(certifications, live, today);
  const unread = live?.unread ?? 0;
  // The pre-rendered page takes the catalogue's day for today, and may stand
  // for weeks: a count of days from it would be wrong, so it has none.
  const daysLeft = (cert) => (today === asOf ? null : daysUntil(cert.retiresOn, today));
  return (
    <PageSection id="retiring" title="Retiring certifications" className={className}>
      {retiring.length > 0 ? (
        <ul className="m-0 list-none divide-y rounded-xl border bg-card p-0">
          {retiring.map((cert) => (
            <RetiringRow key={`${cert.code} ${cert.url}`} cert={cert} daysLeft={daysLeft(cert)} />
          ))}
        </ul>
      ) : (
        <p className="m-0 rounded-xl bg-low px-6 py-6 text-ink-2">
          {unread > 0
            ? 'No retirement was found on the pages that could be read.'
            : 'No retirement is announced for these certifications.'}
        </p>
      )}
      <SourceNote
        source={RETIREMENT_SOURCES[provider]}
        checkedOn={live?.checkedOn ?? asOf}
        unread={unread}
      />
    </PageSection>
  );
}
