/**
 * The lifecycle badge on a certification card, driven by `describeCertStatus`
 * so the words on the page come from the dates, never from a stale field
 * (#461). Renders nothing for an active exam.
 *
 * Pure on purpose: `today` comes from the page's one `useToday(DATA_AS_OF)`
 * call, never from the clock here. The `/<provider>/education` hubs are
 * pre-rendered and hydrated, and a badge that read `new Date()` in render
 * would print "Retiring" in Monday's HTML and "Retired" in Friday's first
 * client render — a hydration mismatch that throws the prerendered DOM away.
 */
import React from 'react';
import { describeCertStatus } from '@/lib/certStatus';

// Light mode is not a tint of dark mode. The `*-300` foregrounds below read
// fine on the dark card, but a `*-500/20` tint over `--card: 0 0% 100%` is a
// near-white surface, where `text-amber-300` lands around 1.5:1 — the badge
// is there and unreadable. Each status therefore carries an `*-800` light
// foreground (≈6:1 on that tint) with the original as the `dark:` variant.
const STATUS_CLASS = {
  expiring: 'bg-amber-500/20 border-amber-500/40 text-amber-800 dark:text-amber-300',
  retired: 'bg-slate-500/20 border-slate-500/40 text-slate-800 dark:text-slate-300',
  beta: 'bg-fuchsia-500/20 border-fuchsia-500/40 text-fuchsia-800 dark:text-fuchsia-300',
  upcoming: 'bg-sky-500/20 border-sky-500/40 text-sky-800 dark:text-sky-300',
};

export default function CertStatusBadge({ cert, today, className = '' }) {
  const { status, label, detail } = describeCertStatus(cert, today);
  if (!label) return null;
  return (
    <span
      data-cert-status={status}
      className={`inline-flex items-center gap-1 px-2 py-0.5 border text-xs font-bold rounded uppercase tracking-wider ${STATUS_CLASS[status] ?? STATUS_CLASS.retired} ${className}`}
    >
      {label}
      {detail ? <span className="normal-case font-semibold opacity-80">· {detail}</span> : null}
    </span>
  );
}
