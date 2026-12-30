import React from 'react';
import { ShieldAlert } from 'lucide-react';
import { toneClasses } from '@/lib/status';

/** A day and time on the reader's own clock, or a plain word when Bee gave none. */
export const beeTime = (value) =>
  value
    ? new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
    : 'an unknown time';

/** Says which hold words were found, or nothing when there are none. */
export function HoldWordNote({ words }) {
  if (!words?.length) return null;
  return (
    <p
      className={`flex items-start gap-2 rounded-xl border p-3 text-sm ${toneClasses('warn').box}`}
    >
      <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <span>
        {words.length === 1 ? 'Hold word' : 'Hold words'} found: {words.join(', ')}.
      </span>
    </p>
  );
}
