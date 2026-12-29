/**
 * The site today: whether anything is wrong, and what goes live next, in two
 * plain sentences at the foot of Home.
 *
 * Whether anything is wrong is read from the same answer as "Waiting for
 * you": the open alerts and the settings the site could not read. When either
 * could not be read, this says that, and never that everything is working.
 * What goes live next is one read of the Calendar, for the roles that may
 * read it; when it fails the sentence is left out, since the Calendar page
 * says why.
 */
import React from 'react';
import { Link } from 'react-router';
import { getJSON } from '@/lib/api';
import { roleLabel, satisfiesRole } from '@/config/adminNav';
import useGuardedLoad from '@/components/admin/shared/useGuardedLoad';

const LINK = 'font-semibold text-link underline decoration-1 underline-offset-4';

const WATCHED = Object.freeze(['workflow-alerts', 'unresolved-secrets']);
const WATCHED_KINDS = Object.freeze(['alert', 'secret']);
const WINDOW_DAYS = 60;

/** Whether both places that raise an alert answered, and answered in full. */
function everyAlertRead(sources) {
  const watched = sources.filter((row) => WATCHED.includes(row.id));
  return watched.length > 0 && !watched.some((row) => row.error || row.restricted);
}

/** The state of the site in words, or null while the read is still out. */
export function siteState({ loaded, error, data }) {
  if (error) return { ok: null, text: 'The alerts could not be read just now.' };
  if (!loaded) return null;
  if (!everyAlertRead(data.sources || [])) {
    return { ok: null, text: 'Not every alert could be read just now.' };
  }
  const open = (data.items || []).filter((item) => WATCHED_KINDS.includes(item.kind)).length;
  if (open === 0) return { ok: true, text: 'Everything is working.' };
  return {
    ok: false,
    text: open === 1 ? 'One thing needs a look.' : `${open} things need a look.`,
  };
}

const loadNext = async () => {
  const now = new Date();
  const to = new Date(now.getTime() + WINDOW_DAYS * 86400000);
  const params = new URLSearchParams({
    from: now.toISOString(),
    to: to.toISOString(),
    kinds: 'content',
  });
  const res = await getJSON(`cms/calendar?${params}`);
  return (res?.items || [])
    .filter((item) => item.status === 'scheduled' && Date.parse(item.start) >= now.getTime())
    .sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
};
const NONE = Object.freeze([]);
const describeError = (err) => err?.message || 'The calendar could not be read.';

const DAY = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric' });

export default function SiteToday({ decisions, role, enabled }) {
  const next = useGuardedLoad(loadNext, {
    enabled: enabled && satisfiesRole(role, 'editor'),
    empty: NONE,
    describeError,
  });
  const state = siteState(decisions);
  const first = next.data?.[0];
  return (
    <section aria-labelledby="home-today" className="space-y-4">
      <h2 id="home-today" className="type-section-title m-0 text-ink">
        The site today
      </h2>
      <div className="space-y-2 rounded-xl bg-low p-4 md:p-6">
        <p className="m-0">
          <b className="text-ink">{state ? state.text : 'Looking…'}</b>{' '}
          <Link
            to={state?.ok === false ? '/admin/health?tab=alerts' : '/admin/health'}
            className={LINK}
          >
            See every check
          </Link>
        </p>
        {first && (
          <p className="m-0">
            Next to go live:{' '}
            <Link to="/admin/calendar" className={LINK}>
              {first.title}
            </Link>
            , on {DAY.format(new Date(first.start))}.
          </p>
        )}
        {next.loaded && !first && (
          <p className="m-0">Nothing is set to go live in the next {WINDOW_DAYS} days.</p>
        )}
        <p className="m-0 text-ink-2">Your role: {roleLabel(role)}.</p>
      </div>
    </section>
  );
}
