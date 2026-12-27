import React from 'react';
import { cn } from '@/lib/utils';

/**
 * StatBlock: one figure with a few words under it that say what it counts.
 *
 * @param {object} props
 * @param {React.ReactNode} props.value - The stat value (string, number, or AnimatedNumber).
 * @param {string} [props.suffix] - Optional suffix rendered after the value (e.g. "+", "%").
 * @param {string} props.label - The words under the value.
 * @param {string} [props.className] - Extra classes.
 */
export default function StatBlock({ value, suffix, label, className = '' }) {
  return (
    <div className={cn('flex flex-col gap-1 rounded-lg bg-low p-6', className)}>
      <span className="text-3xl font-semibold text-ink">
        {value}
        {suffix && <span>{suffix}</span>}
      </span>
      <span className="text-ink-2">{label}</span>
    </div>
  );
}
