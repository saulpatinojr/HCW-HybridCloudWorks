/**
 * The Cert tracker's box on the Dashboard (#2436, T3c): the next three
 * dated deadlines with their label and days remaining, amber inside their
 * kind's warning time and red at seven days or less, and below them one
 * line for the portal checks that are due. Each line opens its record.
 *
 * Drawn for the owner's role only (the route is the owner's alone). It reads
 * `GET cms/cert-tracker/deadlines`, which answers names, labels and days and
 * never where a voucher is. A server without the route (the website is live
 * before the server deploy), or before the container exists, draws nothing,
 * so the Dashboard stays as it was.
 */
import React, { useEffect, useState } from 'react';
import { GraduationCap } from 'lucide-react';
import AdminLink from '@/components/admin/shared/AdminLink';
import { satisfiesRole } from '@/config/adminNav';
import { getJSON } from '@/lib/api';
import { routeMissing } from '@/lib/adminWrite';
import { trackerHref } from '@/lib/itemLinks';
import { examHours } from '@/pages/admin/certTracker/examDetails';
import {
  DEADLINES_ROUTE,
  TONE_CLASSES,
  TONE_WORDS,
  TRACKER_MIN_ROLE,
  daysWords,
  deadlineTone,
} from '@/pages/admin/certTracker/trackerModel';

/** How many deadlines the box lists. */
export const BOX_DEADLINES = 3;

/** What the box draws from an answer, or null for nothing. */
export function boxModel(answer) {
  if (!answer || !Array.isArray(answer.deadlines)) return null;
  const portalChecksDue = Number.isInteger(answer.portalChecksDue) ? answer.portalChecksDue : 0;
  return {
    deadlines: answer.deadlines.slice(0, BOX_DEADLINES),
    more: Math.max(
      0,
      (Number.isInteger(answer.total) ? answer.total : answer.deadlines.length) - BOX_DEADLINES
    ),
    portalChecksDue,
  };
}

function useDeadlines(enabled) {
  const [state, setState] = useState({ model: null, problem: '' });
  useEffect(() => {
    if (!enabled) return undefined;
    let live = true;
    (async () => {
      try {
        const answer = await getJSON(DEADLINES_ROUTE);
        if (live) setState({ model: boxModel(answer), problem: '' });
      } catch (e) {
        if (!live) return;
        // An older server or no storage yet: nothing to show, and nothing is wrong with the Dashboard.
        const quiet = routeMissing(e) || e?.code === 'NOT_PROVISIONED';
        setState({
          model: null,
          problem: quiet ? '' : 'The Cert tracker deadlines could not be read.',
        });
      }
    })();
    return () => {
      live = false;
    };
  }, [enabled]);
  return state;
}

export default function CertTrackerBox({ role, enabled }) {
  // Only a known owner's role: an editor never asks, and a missing role says nothing.
  const owner = Boolean(role) && satisfiesRole(role, TRACKER_MIN_ROLE);
  const { model, problem } = useDeadlines(enabled && owner);
  if (!owner) return null;
  if (problem) {
    return (
      <p className="text-sm text-muted-foreground" role="status">
        {problem}
      </p>
    );
  }
  if (!model) return null;
  const { deadlines, more, portalChecksDue } = model;
  return (
    <section
      aria-labelledby="cert-tracker-box-title"
      className="space-y-3 rounded-xl border border-border bg-card p-4"
    >
      <h2
        id="cert-tracker-box-title"
        className="type-card-title m-0 flex items-center gap-2 text-ink"
      >
        <GraduationCap className="h-4 w-4" aria-hidden="true" /> Certification deadlines
      </h2>
      {deadlines.length === 0 && portalChecksDue === 0 ? (
        <p className="m-0 text-sm text-ink-2">Nothing coming up on the Cert tracker.</p>
      ) : (
        <ul className="m-0 list-none space-y-2 p-0">
          {deadlines.map((d) => {
            const tone = deadlineTone(d);
            const words = TONE_WORDS[tone];
            return (
              <li key={`${d.recordId}-${d.kind}-${d.voucherId ?? ''}-${d.date}`}>
                <AdminLink
                  to={trackerHref(d.recordId)}
                  className={`block rounded-md border px-3 py-2 text-sm no-underline ${TONE_CLASSES[tone]}`}
                >
                  {words ? <strong className="mr-1">{words}:</strong> : null}
                  <span className="font-medium">{d.label}</span> · {d.name} · {d.date}
                  {examHours(d) ? `, ${examHours(d)}` : ''} ({daysWords(d.daysLeft)})
                </AdminLink>
              </li>
            );
          })}
          {portalChecksDue > 0 && (
            <li>
              <AdminLink
                to={trackerHref(null, { tab: 'portal-checks' })}
                className={`block rounded-md border px-3 py-2 text-sm no-underline ${TONE_CLASSES.warning}`}
              >
                Portal checks due: {portalChecksDue}
              </AdminLink>
            </li>
          )}
        </ul>
      )}
      {more > 0 && (
        <p className="m-0 text-sm">
          <AdminLink to={trackerHref(null)}>{more} more on the Cert tracker</AdminLink>
        </p>
      )}
    </section>
  );
}
