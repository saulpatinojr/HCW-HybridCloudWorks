/**
 * Status and Display in the manual entries table, as controls (owner request
 * 2026-12-23): choose another status, or press Display to turn it on or off,
 * and the change is saved at once (useQuickTalkEdit.js). They look like the
 * badges they replace, with a small arrow or a border on hover.
 *
 * Both wait while the talk's own form is open: the form would then be older
 * than what is stored, and its save would be refused.
 */
import React, { useRef, useState } from 'react';
import { ChevronDown, Loader2 } from 'lucide-react';
import StatusBadge from '@/components/admin/shared/StatusBadge';
import { SPEAKING_STATUSES, speakingStatusInfo } from './eventModel';

const FOCUS = 'rounded-full focus-within:ring-2 focus-within:ring-ring';
const FORM_OPEN = 'Close the open form for this talk first';

/**
 * The status badge with the browser's own pull-down laid over it, unseen, so
 * a keyboard, a screen reader and a phone all get the control they know.
 *
 * On some systems an arrow key changes a closed pull-down at each press.
 * Those steps only show; Enter or leaving the control saves the one stopped
 * at, and Escape goes back. A choice made from the open list saves at once.
 * While a save is out the control keeps its focus and takes no other choice.
 */
export function QuickStatus({ name, status, busy, locked, onChange }) {
  const [stepped, setStepped] = useState(null);
  const listOpen = useRef(false);
  const stepping = useRef(false);
  const info = speakingStatusInfo(stepped ?? status);

  const commit = () => {
    setStepped(null);
    stepping.current = false;
    listOpen.current = false;
    if (stepped !== null && stepped !== status && !busy) onChange(stepped);
  };
  const onKeyDown = (e) => {
    if (e.key === 'Escape') {
      setStepped(null);
      listOpen.current = false;
    } else if (e.key === 'Enter' && stepped !== null) {
      e.preventDefault();
      commit();
    } else if (e.key === ' ' || e.key === 'Enter' || e.key === 'F4' || e.altKey) {
      listOpen.current = true;
    } else if (e.key !== 'Tab' && e.key !== 'Shift') {
      stepping.current = !listOpen.current;
    }
  };
  const choose = (e) => {
    if (busy) return;
    if (stepping.current) {
      setStepped(e.target.value);
      return;
    }
    listOpen.current = false;
    setStepped(null);
    onChange(e.target.value);
  };
  let title;
  if (locked) title = FORM_OPEN;
  else if (stepped !== null) title = 'Press Enter to save';
  return (
    <span
      className={`touch-target relative inline-flex items-center gap-1 py-1 ${FOCUS}`}
      title={title}
    >
      <StatusBadge status={info} />
      {busy ? (
        <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-hidden="true" />
      ) : (
        <ChevronDown className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
      )}
      <select
        aria-label={`Status of ${name}`}
        className="absolute inset-0 h-full w-full cursor-pointer bg-background text-sm text-foreground opacity-0 disabled:cursor-not-allowed"
        value={info.id}
        disabled={locked}
        aria-disabled={busy || undefined}
        onChange={choose}
        onKeyDown={onKeyDown}
        onPointerDown={() => {
          listOpen.current = true;
          stepping.current = false;
        }}
        onBlur={commit}
      >
        {SPEAKING_STATUSES.map((id) => (
          <option key={id} value={id}>
            {speakingStatusInfo(id).label}
          </option>
        ))}
      </select>
    </span>
  );
}

/** Whether the talk is shown on the site: press to change it. `children` is its badge. */
export function QuickDisplay({ name, shown, busy, locked, onChange, children }) {
  const next = shown ? 'Hide it from the site' : 'Show it on the site';
  const when = shown
    ? 'It comes off at the next publish.'
    : 'It appears at the next publish, unless its status is Idea, Proposed or Declined.';
  return (
    <button
      type="button"
      className="touch-target rounded-md py-1 text-left underline decoration-1 underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60 aria-disabled:opacity-60"
      aria-label={`${shown ? 'On' : 'Off'} your site: ${name}. ${next}`}
      title={locked ? FORM_OPEN : `${next}. ${when}`}
      disabled={locked}
      aria-disabled={busy || undefined}
      onClick={() => !busy && onChange(!shown)}
    >
      {children}
    </button>
  );
}
