import React from 'react';
import { cn } from '@/lib/utils';

/**
 * How a page under a hub opens: its name, a sentence on what it holds, and
 * whatever belongs beside them. The nine hubs and the home page have their
 * own openings; every other public page uses this one, so a reader always
 * finds the same thing in the same place (docs/standards/site-design-system.md).
 *
 * @param {object} props
 * @param {React.ReactNode} props.title - The page's one <h1>.
 * @param {React.ReactNode} [props.lead] - One or two sentences under it.
 * @param {React.ReactNode} [props.aside] - A figure or an action beside the words.
 * @param {React.ReactNode} [props.children] - Anything that sits under the words.
 * @param {string} [props.className]
 */
export default function PageIntro({ title, lead, aside, children, className }) {
  return (
    <header
      className={cn(
        'mb-10 grid gap-6 md:mb-12',
        aside && 'lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end lg:gap-12',
        className
      )}
    >
      <div className="min-w-0">
        <h1 className="type-page-title m-0 text-ink">{title}</h1>
        {lead && <p className="type-lead m-0 mt-3 text-ink-2">{lead}</p>}
        {children}
      </div>
      {aside}
    </header>
  );
}
