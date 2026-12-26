/**
 * /speaking: the talks given, what is coming up, the session cards, and how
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
 * that file and the live copy, as the session cards below the lists do.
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
import React, { useMemo } from 'react';
import { Helmet } from 'react-helmet-async';
import { Link } from 'react-router';
import { Card, CardContent } from '@/components/ui/card';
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
import { OWNER_NAME, OWNER_ROLE } from './about/aboutProfile';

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
    <span className="inline-flex gap-3 text-sm">
      {slidesUrl && <OutsideLink href={slidesUrl}>Slides</OutsideLink>}
      {videoUrl && <OutsideLink href={videoUrl}>Recording</OutsideLink>}
    </span>
  );
}

function Talk({ talk }) {
  return (
    <li>
      <Card className="glass-panel">
        <CardContent className="p-5 space-y-3">
          <div className="space-y-1">
            <h3 className="text-lg font-semibold text-slate-900 dark:text-white">
              {talk.eventUrl ? (
                <OutsideLink href={talk.eventUrl}>{talk.name}</OutsideLink>
              ) : (
                talk.name
              )}
            </h3>
            <p className="text-sm text-slate-700 dark:text-slate-300">
              <time dateTime={talk.day}>{talk.dateLabel}</time>
              {talk.location && <span> · {talk.location}</span>}
            </p>
          </div>
          {talk.sessions.length > 0 && (
            <ul className="space-y-1.5">
              {talk.sessions.map((session, index) => (
                <li
                  key={`${index}-${session.title}`}
                  className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-slate-800 dark:text-slate-200"
                >
                  <span>{session.title}</span>
                  <TalkLinks slidesUrl={session.slidesUrl} videoUrl={session.videoUrl} />
                </li>
              ))}
            </ul>
          )}
          {talk.slidesUrl && <TalkLinks slidesUrl={talk.slidesUrl} />}
        </CardContent>
      </Card>
    </li>
  );
}

function TalkList({ id, title, note, talks }) {
  return (
    <section aria-labelledby={id} className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id={id} className="text-2xl font-bold text-slate-900 dark:text-white font-display">
          {title}
        </h2>
        {note && <p className="text-sm font-mono text-slate-600 dark:text-slate-400">{note}</p>}
      </div>
      <ul className="space-y-4">
        {talks.map((talk) => (
          <Talk key={talk.id} talk={talk} />
        ))}
      </ul>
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

      <div className="relative w-full max-w-5xl mx-auto px-4 md:px-8 py-10 space-y-12 bg-background text-foreground">
        <header className="space-y-5">
          <h1 className="text-3xl sm:text-5xl font-bold tracking-tight text-slate-900 dark:text-white font-display">
            Speaking
          </h1>
          <p className="text-base sm:text-lg text-slate-700 dark:text-slate-300 leading-relaxed max-w-2xl">
            Talks I have given, what is coming up, and how to invite me to speak.
          </p>
          <Link to={INVITE_PATH} className={buttonVariants({ size: 'lg' })}>
            Invite me to speak
          </Link>
        </header>

        {line && (
          <p
            role="status"
            className="glass-panel rounded-2xl p-6 text-slate-700 dark:text-slate-300"
          >
            {line}
          </p>
        )}

        {showLists && upcoming.length > 0 && (
          <TalkList id="speaking-coming-up" title="Coming up" talks={upcoming} />
        )}

        {showLists && past.length > 0 && (
          <TalkList
            id="speaking-past"
            title="Past talks"
            note={talkCountLabel(past.length)}
            talks={past}
          />
        )}

        {/* The session cards that were on the About page until 2026-12-26.
            They load in the browser, and only once the visitor has scrolled
            near them, so the lists above are on screen first. */}
        <section aria-labelledby="speaking-sessions" className="space-y-6">
          <h2
            id="speaking-sessions"
            className="text-2xl font-bold text-slate-900 dark:text-white font-display"
          >
            Sessions
          </h2>
          <p className="text-slate-700 dark:text-slate-300 max-w-2xl">
            Cards for last year, this year and what is coming, with each event&apos;s place and
            sessions.
          </p>
          <CustomSessionizeWidget />
        </section>
      </div>
    </>
  );
}
