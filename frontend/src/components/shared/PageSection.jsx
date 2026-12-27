import React from 'react';
import { cn } from '@/lib/utils';

/**
 * A titled part of a page: a heading, a way on to more of the same at its
 * side, a sentence under it when one is needed, and the part itself. The
 * heading says what the part is, so nothing stands above it: no label, no
 * number (docs/standards/site-design-system.md, "Text").
 *
 * @param {object} props
 * @param {React.ReactNode} [props.title] - The part's heading.
 * @param {React.ReactNode} [props.lead] - One sentence under the heading.
 * @param {React.ReactNode} [props.actions] - A link or a button beside the heading.
 * @param {React.ReactNode} props.children - The part.
 * @param {string} [props.className] - Extra classes for the <section>.
 * @param {string} [props.id] - An anchor id.
 */
export default function PageSection({ title, lead, actions, children, className = '', id }) {
  return (
    <section
      id={id}
      aria-label={typeof title === 'string' ? title : undefined}
      className={cn('relative min-w-0', className)}
    >
      {/* The words are one block and the link the other: the sentence is always
          under the heading, and the link at the right edge of the part below. */}
      <div className="mb-6 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <div className="min-w-0 grow basis-80">
          {title && <h2 className="type-section-title m-0 text-ink">{title}</h2>}
          {lead && <p className="type-lead mt-2 mb-0 text-ink-2">{lead}</p>}
        </div>
        {actions && <div className="flex max-w-full min-w-0 items-center gap-3">{actions}</div>}
      </div>
      {children}
    </section>
  );
}
