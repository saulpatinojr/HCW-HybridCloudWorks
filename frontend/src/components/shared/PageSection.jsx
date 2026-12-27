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
      <div className="mb-6 flex flex-wrap items-center justify-between gap-x-6 gap-y-1">
        {title && <h2 className="type-section-title text-ink">{title}</h2>}
        {actions && <div className="flex max-w-full min-w-0 items-center gap-3">{actions}</div>}
        {/* The line around it is what takes the full width: the sentence itself
            stops at a readable length, so on its own it could fit beside the link. */}
        {lead && (
          <div className="basis-full">
            <p className="type-lead m-0 text-ink-2">{lead}</p>
          </div>
        )}
      </div>
      {children}
    </section>
  );
}
