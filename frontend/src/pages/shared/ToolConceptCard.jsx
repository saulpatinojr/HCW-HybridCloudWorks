/**
 * One card on the GitHub and FinOps tools pages: what the tool is, a small
 * panel showing what it would report, and its two buttons.
 *
 * The tools on those pages are descriptions, not working tools: the panels
 * hold example values and the buttons do nothing yet. Both were so before
 * this card existed; it only gives the nine cards one look.
 */
import React from 'react';
import { Button } from '@/components/ui/button';

/** Lines of `[label, value]` in the card's panel. */
export function ToolFacts({ facts }) {
  return (
    <dl className="m-0 grid gap-2">
      {facts.map(([label, value]) => (
        <div key={label} className="flex flex-wrap justify-between gap-x-4">
          <dt className="text-ink-2">{label}</dt>
          <dd className="m-0 font-semibold text-ink">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export default function ToolConceptCard({
  title,
  headingLevel: Heading = 'h2',
  text,
  badge,
  children,
  actions,
}) {
  return (
    <article className="flex flex-col gap-4 rounded-xl border border-border bg-card p-6">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Heading className="type-card-title text-ink">{title}</Heading>
        {badge && (
          <span className="rounded-full bg-soft px-3 py-1 text-sm font-semibold text-on-soft">
            {badge}
          </span>
        )}
      </div>
      <p className="m-0 text-ink-2">{text}</p>
      <div className="grow rounded-lg bg-low p-4">{children}</div>
      <div className="flex flex-wrap gap-2">
        {actions.map((label, index) => (
          <Button key={label} type="button" variant={index === 0 ? 'secondary' : 'outline'}>
            {label}
          </Button>
        ))}
      </div>
    </article>
  );
}
