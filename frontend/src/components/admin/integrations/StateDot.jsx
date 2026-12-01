/**
 * The credential lights, shared by every Integrations Hub tab (#570).
 *
 * ## Four lights, not three
 *
 * Three were the ask: not set, live and rejected. The fourth, "going live",
 * exists because App Service caches Key Vault references for up to 24 hours:
 * for a little while after you paste, the vault has the new value and the
 * running worker does not. Showing "live" there would claim a rotation had
 * taken effect when it had not; showing "not set" would say "never inserted"
 * one second after inserting it.
 */

import React from 'react';
import { toneClasses } from '@/lib/status';

// The dot's soft halo, one for each tone. Written out in full because the
// stylesheet is only given a class it can read as a whole word.
const HALO = Object.freeze({
  ok: 'ring-ok/30',
  warn: 'ring-warn/30',
  bad: 'ring-bad/30',
  neutral: 'ring-muted-foreground/20',
});

/**
 * How each credential state reads to someone scanning the page.
 *
 * `tone` names the state (ok, warn, bad or neutral) and gives the dot its
 * colour; `label` is the words. Both matter: a colour alone is no use to
 * anyone reading this without colour vision, so every place that draws a
 * light prints its label beside it, and the dot carries a title as well.
 */
export const STATE_PRESENTATION = Object.freeze({
  live: {
    tone: 'ok',
    label: 'Live',
    hint: 'Resolved and working.',
  },
  pending: {
    tone: 'warn',
    label: 'Stored — going live',
    hint: 'In the vault. This worker still holds the previous value until it recycles.',
  },
  failing: {
    tone: 'bad',
    label: 'Rejected',
    hint: 'A real value is configured and the upstream service refused it.',
  },
  never: {
    tone: 'neutral',
    label: 'Not set',
    hint: 'Never seeded, or the Key Vault reference is not resolving.',
  },
});

// Kept exported from here: the Integrations tabs import it from this file.
export { relativeTime } from '@/components/admin/shared/relativeTime';

export function StateDot({ state }) {
  const presentation = STATE_PRESENTATION[state] ?? STATE_PRESENTATION.never;
  return (
    <span
      className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full ring-4 ${toneClasses(presentation.tone).dot} ${HALO[presentation.tone]}`}
      data-tone={presentation.tone}
      role="img"
      aria-label={presentation.label}
      title={`${presentation.label} — ${presentation.hint}`}
    />
  );
}

/** The four counts, in words and lights, for a list of credential rows. */
export function StateCounts({ secrets }) {
  const counts = { live: 0, pending: 0, failing: 0, never: 0 };
  for (const item of secrets ?? []) counts[item.state] = (counts[item.state] ?? 0) + 1;
  return (
    <div className="flex flex-wrap items-center gap-4 rounded-lg border bg-muted/30 px-4 py-3 text-sm">
      <span className="flex items-center gap-2">
        <StateDot state="live" /> {counts.live} live
      </span>
      <span className="flex items-center gap-2">
        <StateDot state="pending" /> {counts.pending} going live
      </span>
      <span className="flex items-center gap-2">
        <StateDot state="failing" /> {counts.failing} rejected
      </span>
      <span className="flex items-center gap-2">
        <StateDot state="never" /> {counts.never} not set
      </span>
    </div>
  );
}
