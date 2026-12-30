/**
 * The credential lights, shared by every Integrations Hub tab (#570).
 *
 * ## Four lights, not three
 *
 * Three were the ask: not set, active and refused. The fourth, "pending",
 * exists because App Service caches Key Vault references for up to 24 hours:
 * for a little while after you paste, the vault has the new value and the
 * running worker does not. Showing "active" there would claim a rotation had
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
    label: 'Active',
    hint: 'In use, and nothing has refused it.',
  },
  pending: {
    tone: 'warn',
    label: 'Pending',
    hint: 'Saved. A running server uses the old key until it restarts, or until this one is activated where that is offered.',
  },
  failing: {
    tone: 'bad',
    label: 'Error',
    hint: 'A key is saved, but the service refused it.',
  },
  never: {
    tone: 'neutral',
    label: 'Disabled (not set)',
    hint: 'No key is saved, or the server can’t read it from Key Vault.',
  },
});

/** Not one of the server's lights: a key this site lists and does not hold. */
export const KEPT_ELSEWHERE = Object.freeze({
  tone: 'neutral',
  label: 'Kept elsewhere',
  hint: 'This site lists the key and does not hold it, so it has no light of its own.',
});

/** How a row's state reads: one of the lights, or kept elsewhere. An unknown state is not set. */
export const presentationOf = (state) =>
  state === 'elsewhere' ? KEPT_ELSEWHERE : (STATE_PRESENTATION[state] ?? STATE_PRESENTATION.never);

// Kept exported from here: the Integrations tabs import it from this file.
export { relativeTime } from '@/components/admin/shared/relativeTime';

export function StateDot({ state }) {
  const presentation = presentationOf(state);
  return (
    <span
      className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full ring-4 ${toneClasses(presentation.tone).dot} ${HALO[presentation.tone]}`}
      data-tone={presentation.tone}
      role="img"
      aria-label={presentation.label}
      title={`${presentation.label}: ${presentation.hint}`}
    />
  );
}
