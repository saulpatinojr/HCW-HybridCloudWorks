/**
 * /frameworks: the cloud vendors' pillar sets, side by side.
 *
 * Everything a vendor is said to define here is read from one file,
 * config/wellArchitectedPillars.js, through lib/frameworkComparison.js: the
 * framework's name, its pillars in the vendor's own order and wording, the
 * vendor page they were read from and the day that page was checked. A set
 * with no recorded source is not shown.
 *
 * WHAT THE PAGE DOES NOT DO. It gives no score, no ranking and no opinion,
 * and it does not line one vendor's pillar up with another's: the file holds
 * no sourced statement that two pillars are the same thing, so each vendor
 * has a column of its own. That is also why this is three lists with
 * headings and not one table, whose rows would say "these belong together".
 *
 * NO `<main>` HERE: the site's layout already wraps every page in one.
 */
import React from 'react';
import { Helmet } from 'react-helmet-async';
import { ExternalLink } from 'lucide-react';
import PageIntro from '@/components/shared/PageIntro';
import PageSection from '@/components/shared/PageSection';
import { comparedFrameworks, FRAMEWORKS_COMPARE_PATH } from '@/lib/frameworkComparison';

const SITE = 'https://hybridcloudworks.com';

/*
 * WORDS FOR THE OWNER TO REVIEW. Each is a word the site already uses for
 * the same thing: the hub menus' "Frameworks", the framework page's
 * "Pillars" tab, and "Source" and "checked on" from that page's scores. The
 * rest of the page's text is the vendors' own names, from the pillar file.
 */
export const FRAMEWORKS_COMPARE_WORDS = Object.freeze({
  title: 'Frameworks',
  metaTitle: 'Frameworks | Hybrid Cloud Works',
  pillars: 'Pillars',
  source: 'Source',
  checkedOn: 'checked on',
  none: 'Nothing has been published yet.',
  // Read by a screen reader after a link to a vendor's page; not shown.
  newTab: '(opens in a new tab)',
});

/** The search result's line: the word "Pillars" and the vendors' own framework names. */
const metaDescription = (sets) =>
  `${FRAMEWORKS_COMPARE_WORDS.pillars}: ${sets.map((set) => set.frameworkName).join(', ')}.`;

const OUT_LINK = 'text-link hover:underline';

/**
 * A link to a vendor's page. It opens in a new tab and says so to a screen
 * reader; `about` is read before that, for a link whose own words ("Source")
 * are the same in every column.
 */
function OutLink({ href, about = '', children }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={OUT_LINK}>
      {children}
      <span className="sr-only">
        {about && ` ${about}`} {FRAMEWORKS_COMPARE_WORDS.newTab}
      </span>
    </a>
  );
}

/** A name that is a link when the file gives its address, and plain text when it does not. */
function Named({ href, children }) {
  return href ? <OutLink href={href}>{children}</OutLink> : children;
}

/** One vendor's framework: its name, its pillars in its own order, and where they were read. */
function FrameworkColumn({ set }) {
  // The name alone names the column and its list. The heading holds a link,
  // whose hidden "(opens in a new tab)" is not part of the framework's name.
  const headingId = `framework-${set.provider}-name`;
  return (
    <article
      aria-labelledby={headingId}
      data-testid={`framework-${set.provider}`}
      className="flex min-w-0 flex-col rounded-xl border border-border bg-card p-6"
    >
      <h3 className="type-card-title m-0 text-ink">
        <Named href={set.frameworkUrl}>
          <span id={headingId}>{set.frameworkName}</span>
        </Named>
      </h3>
      <ul aria-labelledby={headingId} className="m-0 mt-4 list-none space-y-2 p-0 text-ink">
        {set.pillars.map((pillar) => (
          <li key={pillar.id}>
            <Named href={pillar.docUrl}>{pillar.label}</Named>
          </li>
        ))}
      </ul>
      <p className="m-0 mt-auto pt-6 text-ink-2">
        <OutLink href={set.sourceUrl} about={set.frameworkName}>
          <ExternalLink aria-hidden="true" className="mr-1 inline size-4 align-text-bottom" />
          {FRAMEWORKS_COMPARE_WORDS.source}
        </OutLink>
        , {FRAMEWORKS_COMPARE_WORDS.checkedOn} <time dateTime={set.checkedOn}>{set.checkedOn}</time>
      </p>
    </article>
  );
}

/**
 * @param {{ sets?: ReturnType<typeof comparedFrameworks> }} props `sets` is
 *   for tests; the page reads the pillar file.
 */
export default function FrameworksComparePage({ sets = comparedFrameworks() }) {
  return (
    <div className="page-shell flex-grow">
      <Helmet>
        <title>{FRAMEWORKS_COMPARE_WORDS.metaTitle}</title>
        {sets.length > 0 && <meta name="description" content={metaDescription(sets)} />}
        <link rel="canonical" href={`${SITE}${FRAMEWORKS_COMPARE_PATH}`} />
        <meta property="og:title" content={FRAMEWORKS_COMPARE_WORDS.metaTitle} />
        {sets.length > 0 && <meta property="og:description" content={metaDescription(sets)} />}
      </Helmet>
      <PageIntro title={FRAMEWORKS_COMPARE_WORDS.title} />
      {sets.length === 0 ? (
        <p className="rounded-xl bg-low px-6 py-12 text-ink" data-testid="no-frameworks">
          {FRAMEWORKS_COMPARE_WORDS.none}
        </p>
      ) : (
        <PageSection title={FRAMEWORKS_COMPARE_WORDS.pillars}>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {sets.map((set) => (
              <FrameworkColumn key={set.provider} set={set} />
            ))}
          </div>
        </PageSection>
      )}
    </div>
  );
}
