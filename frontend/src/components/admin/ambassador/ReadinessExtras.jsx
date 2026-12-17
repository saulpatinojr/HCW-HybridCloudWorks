/**
 * The parts of the readiness panel that appear only when the server sends
 * them (readinessView.js says which, and reads them): the score on verified
 * evidence only, the note under a requirement met only with unverified
 * evidence, the hand-entered rows that name no requirement, and, for the
 * Evidence tab's guide, the period that was scored. Each draws nothing when
 * its field is absent, so against a server that does not send them the
 * panel is as it was.
 */
import React from 'react';
import { Link, useInRouterContext } from 'react-router';
import {
  evidenceRowHref,
  scoredPeriodText,
  unfiledRows,
  unverifiedNote,
  verifiedScoreOf,
} from './readinessView';

/** "62% on verified evidence only", beside the score. */
export function VerifiedScore({ readiness }) {
  const score = verifiedScoreOf(readiness);
  if (score === null) return null;
  return (
    <span className="text-xs text-muted-foreground" data-testid="readiness-verified-score">
      <span className="font-semibold tabular-nums text-foreground">{score}%</span> on verified
      evidence only
    </span>
  );
}

/**
 * The period the server chose to score, in words. For a place that shows
 * counts without the server's explanation; the panel itself does not draw
 * it, because that explanation already names the dates.
 */
export function ScoredPeriod({ readiness, askedPeriod }) {
  const text = scoredPeriodText(readiness, askedPeriod);
  if (!text) return null;
  return (
    <p className="mb-0 text-xs text-muted-foreground" data-testid="readiness-period">
      {text}.
    </p>
  );
}

/** Under a requirement: it is met only because of evidence not verified yet. */
export function UnverifiedNote({ requirement }) {
  const text = unverifiedNote(requirement);
  if (!text) return null;
  return (
    <p className="mb-0 w-full text-xs text-warn" data-testid="readiness-unverified-note">
      {text}
    </p>
  );
}

/** A link inside the admin: the router's when there is one, a plain link otherwise. */
function AdminLink({ to, children }) {
  const routed = useInRouterContext();
  if (!routed) {
    return (
      <a href={to} className="underline">
        {children}
      </a>
    );
  }
  return (
    <Link to={to} className="underline">
      {children}
    </Link>
  );
}

/**
 * The hand-entered rows that name no requirement, each a link to that row on
 * the Evidence tab, where Edit has the requirement to pick.
 */
export function UnfiledList({ readiness }) {
  const rows = unfiledRows(readiness);
  if (rows.length === 0) return null;
  return (
    <div className="text-xs" data-testid="readiness-unfiled">
      {/* How many there are, and that they do not count yet, is in the explanation above. */}
      <p className="mb-1 text-warn">
        Entered by hand and not filed under a requirement. Open one, press Edit and pick the
        requirement it counts toward:
      </p>
      <ul className="list-disc space-y-0.5 pl-5">
        {rows.map((row) => (
          <li key={row.id}>
            <AdminLink to={evidenceRowHref(row.id)}>{row.title}</AdminLink>
            {row.date && <span className="text-muted-foreground"> · {row.date}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}
