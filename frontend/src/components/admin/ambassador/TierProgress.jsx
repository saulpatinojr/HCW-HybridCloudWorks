/**
 * Where a program's points stand this year: the tier reached, the next one
 * and what is still to earn, with a bar. One line on a card; with every tier
 * listed in the details dialog. Draws nothing for a program without tiers.
 */
import React from 'react';
import { Circle, CircleCheck } from 'lucide-react';
import { tierProgress } from './membershipModel';

const points = (n) => `${n.toLocaleString('en-US')} ${n === 1 ? 'point' : 'points'}`;

/** The state in words, which the bar only repeats. */
export function tierWords({ year, total, current, next, toNext }) {
  const reached = current ? current.label : 'No tier yet';
  const ahead = next ? `${points(toNext)} to ${next.label}` : 'the highest tier';
  return `${year}: ${reached}, ${points(total)} · ${ahead}`;
}

export default function TierProgress({ program, evidence, today, detailed = false }) {
  const progress = evidence ? tierProgress(program, evidence, today) : null;
  if (!progress) return null;
  const { total, next, tiers } = progress;
  const goal = next?.credits || total || 1;
  return (
    <div data-testid="tier-progress">
      <p className="mb-1 text-xs font-medium">{tierWords(progress)}</p>
      <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
        <div
          className="h-full rounded-full bg-primary"
          style={{ width: `${Math.min(100, Math.round((total / goal) * 100))}%` }}
        />
      </div>
      {detailed && (
        <ul className="mt-2 space-y-1 text-sm" aria-label="Tiers">
          {tiers.map((tier) => {
            const reached = tier.credits <= total;
            const Mark = reached ? CircleCheck : Circle;
            return (
              <li key={`${tier.credits}-${tier.label}`} className="flex items-center gap-1.5">
                <Mark className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span className="sr-only">{reached ? 'Reached: ' : 'Not reached: '}</span>
                {tier.label}, {points(tier.credits)}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
