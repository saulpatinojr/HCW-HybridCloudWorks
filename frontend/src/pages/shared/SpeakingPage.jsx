/**
 * /speaking: what is coming up, the session cards, the talks given, and how
 * to invite the speaker. Until this page the talks were only in a widget on /about that
 * loads in the browser, so a search engine or a conference organiser reading
 * the page's source saw none of them.
 *
 * THE TALKS ARE IN THE HTML. The deploy writes the published speaking
 * snapshot to a file before the site is built, and the build hands that file
 * to this page as its seed (scripts/prerender-routes.mjs, `readSpeakingSeed`),
 * so the list is part of the page that is built ahead of time. A page that
 * arrived with a seed does not read the list again (`usePublicData` skips the
 * fetch for a seeded key), so it shows the talks as of the last deploy. A
 * visitor who reaches the page by a link inside the site reads the newer of
 * that file and the live copy, as the session cards do.
 *
 * A build with no data file (a local build, a pull request's build) has no
 * seed, and the page is built in its "Loading talks…" state: it never says
 * there are no talks when it simply has not read them.
 *
 * Which rows are shown, and in which list, is lib/speakingPage.js. Every word
 * about a talk comes from the snapshot and is rendered as plain text.
 *
 * NO `<main>` HERE: the site's layout already wraps every page in one.
 */
import React, { useMemo, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { Link } from 'react-router';
import { buttonVariants } from '@/components/ui/button';
import { usePublicData } from '@/hooks/usePublicData';
import { usePrerenderedData } from '@/hooks/prerenderData';
import { useToday } from '@/lib/certStatus';
import { loadSpeakingSnapshot } from '@/components/widgets/sessionizeFeed';
import CustomSessionizeWidget from '@/components/widgets/CustomSessionizeWidget';
import {
  SPEAKING_BUILT_ON_KEY,
  SPEAKING_SNAPSHOT_KEY,
  snapshotDay,
  snapshotWasRead,
  speakingJsonLd,
  speakingLists,
  talkCountLabel,
} from '@/lib/speakingPage';
import BookTimeButton from './BookTimeButton';
import { OWNER_NAME, OWNER_ROLE } from './about/aboutProfile';
import UpcomingTalks from './UpcomingTalks';

const SITE = 'https://hybridcloudworks.com';
const TITLE = `Speaking | ${OWNER_NAME} | Hybrid Cloud Works`;
const DESCRIPTION = `Talks given by ${OWNER_NAME}, upcoming sessions, and how to invite him to speak.`;
// The Contact section of the About page, with the form started on the
// speaking topic (about/ContactSection.jsx).
const INVITE_PATH = '/about?topic=speaking#contact';

const OUTSIDE_LINK = 'text-primary underline underline-offset-2 hover:opacity-80';

function OutsideLink({ href, children }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={OUTSIDE_LINK}>
      {children}
    </a>
  );
}

/** "Slides" and "Recording", each only when the talk has that link. */
function TalkLinks({ slidesUrl, videoUrl }) {
  if (!slidesUrl && !videoUrl) return null;
  return (
    <span className="inline-flex gap-3">
      {slidesUrl && <OutsideLink href={slidesUrl}>Slides</OutsideLink>}
      {videoUrl && <OutsideLink href={videoUrl}>Recording</OutsideLink>}
    </span>
  );
}

/** The day and month; the year stands over the rows, and is said to a screen reader. */
function TalkDate({ talk }) {
  const year = talk.day.slice(0, 4);
  return (
    <time dateTime={talk.day} className="shrink-0 text-ink-2 md:w-32">
      {talk.dateLabel.replace(` ${year}`, '')}
      <span className="sr-only"> {year}</span>
    </time>
  );
}

/** One talk on one line where it fits: the date, the event, the place, the links. */
function Talk({ talk, hidden }) {
  return (
    <li
      hidden={hidden}
      className="border-t border-border py-3 first:border-t-0 md:flex md:items-baseline md:gap-4"
    >
      <TalkDate talk={talk} />
      <div className="min-w-0 grow">
        <h4 className="m-0 inline text-base font-semibold text-ink">
          {talk.eventUrl ? <OutsideLink href={talk.eventUrl}>{talk.name}</OutsideLink> : talk.name}
        </h4>
        {talk.location && <span className="text-ink-2">, {talk.location}</span>}
        {talk.sessions.length > 0 && (
          <ul className="m-0 list-none p-0 text-ink-2">
            {talk.sessions.map((session, index) => (
              <li key={`${index}-${session.title}`} className="flex flex-wrap gap-x-3">
                <span>{session.title}</span>
                <TalkLinks slidesUrl={session.slidesUrl} videoUrl={session.videoUrl} />
              </li>
            ))}
          </ul>
        )}
      </div>
      {talk.slidesUrl && <TalkLinks slidesUrl={talk.slidesUrl} />}
    </li>
  );
}

/** The talks under their years, in the order they come. */
function byYear(talks) {
  const years = new Map();
  talks.forEach((talk, place) => {
    const year = talk.day.slice(0, 4);
    years.set(year, [...(years.get(year) ?? []), { talk, place }]);
  });
  return [...years];
}

/** How many talks a list opens with. */
const TALKS_SHOWN = 5;

/**
 * Talks as slim rows under their year, the first five showing. The rest are
 * in the page all the same, hidden until asked for, so a search engine and
 * the browser's own copy of the built page both hold every one.
 */
function TalkList({ id, title, talks }) {
  const [all, setAll] = useState(false);
  const isHidden = (place) => !all && place >= TALKS_SHOWN;
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className="type-section-title mt-0 mb-6 text-ink">
        {title}
      </h2>
      <div className="rounded-xl border bg-card px-6 py-3 md:px-8 md:py-6">
        {byYear(talks).map(([year, rows]) => (
          <div
            key={year}
            hidden={isHidden(rows[0].place)}
            className="py-3 md:grid md:grid-cols-[6rem_minmax(0,1fr)] md:gap-x-4"
          >
            <h3 className="type-card-title m-0 py-3 text-ink">{year}</h3>
            <ul className="m-0 list-none p-0">
              {rows.map(({ talk, place }) => (
                <Talk key={talk.id} talk={talk} hidden={isHidden(place)} />
              ))}
            </ul>
          </div>
        ))}
      </div>
      {talks.length > TALKS_SHOWN && (
        <button
          type="button"
          aria-expanded={all}
          onClick={() => setAll(!all)}
          className={`${buttonVariants({ variant: 'outline', size: 'lg' })} mt-6 text-ink`}
        >
          {all ? 'Show the latest five' : `Show all ${talkCountLabel(talks.length)}`}
        </button>
      )}
    </section>
  );
}

/** The one line shown in place of the lists, or null when there are talks to list. */
function statusLine({ loading, failed, empty }) {
  if (loading) return 'Loading talks…';
  if (failed) return 'The talk list could not be loaded just now.';
  if (empty) return 'No talks are listed yet.';
  return null;
}

export default function SpeakingPage() {
  const { data, loading, error } = usePublicData(
    () => loadSpeakingSnapshot(),
    SPEAKING_SNAPSHOT_KEY
  );
  // While the page built ahead of time is being picked up by the browser,
  // "today" is the day of the build, which both sides know; after that it is
  // the visitor's own date. See `useToday`.
  const builtOn = usePrerenderedData(SPEAKING_BUILT_ON_KEY);
  const today = useToday(builtOn || snapshotDay(data));
  const { upcoming, past } = useMemo(() => speakingLists(data?.items, today), [data, today]);

  const failed = !loading && (Boolean(error) || !snapshotWasRead(data));
  const line = statusLine({ loading, failed, empty: upcoming.length + past.length === 0 });
  const showLists = !line;

  return (
    <>
      <Helmet>
        <title>{TITLE}</title>
        <meta name="description" content={DESCRIPTION} />
        <link rel="canonical" href={`${SITE}/speaking`} />
        <meta property="og:title" content={TITLE} />
        <meta property="og:description" content={DESCRIPTION} />
        <script type="application/ld+json">
          {speakingJsonLd({
            name: OWNER_NAME,
            role: OWNER_ROLE,
            talks: showLists ? [...upcoming, ...past] : [],
          })}
        </script>
      </Helmet>

      <div className="page-shell relative page-sections bg-background text-foreground">
        <header className="space-y-6">
          <h1 className="type-page-title text-ink">Speaking</h1>
          <p className="type-lead text-ink-2">
            Talks I have given, what is coming up, and how to invite me to speak.
          </p>
          <div className="flex flex-wrap gap-3">
            <Link to={INVITE_PATH} className={buttonVariants({ size: 'lg' })}>
              Invite me to speak
            </Link>
            <BookTimeButton variant="outline" className="text-ink" />
          </div>
        </header>

        {line && (
          <p role="status" className="m-0 rounded-xl bg-low p-6 text-ink-2">
            {line}
          </p>
        )}

        {showLists && upcoming.length > 0 && <UpcomingTalks talks={upcoming} today={today} />}

        {/* The session cards that were on the About page until 2026-12-26.
            They load in the browser, and only once the visitor is near them. */}
        <section aria-labelledby="speaking-sessions">
          <h2 id="speaking-sessions" className="type-section-title mt-0 mb-2 text-ink">
            Sessions
          </h2>
          <p className="mt-0 mb-6 page-text text-ink-2">
            The newest events, with what each one was about and where it was.
          </p>
          <CustomSessionizeWidget />
        </section>

        {showLists && past.length > 0 && (
          <TalkList id="speaking-past" title="Past talks" talks={past} />
        )}
      </div>
    </>
  );
}
