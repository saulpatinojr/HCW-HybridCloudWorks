/**
 * Rows: how Admin lists things, the same way everywhere. One card, one row a
 * thing, and in each row the same places: when, what it is, where it stands,
 * and what you can do. A row is never a table, so on a phone it folds into
 * lines and nothing is cut off or scrolled sideways.
 *
 *   January 14   Harbor Cloud Summit                Accepted        [Edit]
 *   2027         Landing zones, virtual             On your site
 *
 * The title is a heading, so a screen reader can go from row to row. `lead`,
 * `facts` and `actions` are each left out when there is nothing to say.
 */
import React from 'react';
import { cn } from '@/lib/utils';

/** The card and the list. `label` names the list for a screen reader. */
export function Rows({ label, className, children }) {
  return (
    <ul
      aria-label={label}
      className={cn(
        'm-0 list-none divide-y divide-border rounded-xl border bg-card px-4 py-0 md:px-6',
        className
      )}
    >
      {children}
    </ul>
  );
}

/**
 * @param {object} props
 * @param {React.ReactNode} [props.lead] a date, in two lines, before the title
 * @param {React.ReactNode} [props.picture] a small picture before the title
 * @param {React.ReactNode} props.title plain words, or the link that opens the thing
 * @param {'h2' | 'h3' | 'h4'} [props.as] the title's heading level
 * @param {React.ReactNode} [props.children] the small lines under the title
 * @param {React.ReactNode} [props.facts] where it stands: a status, then a word or two
 * @param {React.ReactNode} [props.actions] the row's buttons
 */
export function Row({
  lead,
  picture,
  title,
  as: Heading = 'h3',
  facts,
  actions,
  className,
  children,
  ...rest
}) {
  return (
    <li
      className={cn(
        'flex flex-col gap-3 py-4 lg:flex-row lg:items-center lg:gap-6 lg:py-6',
        className
      )}
      {...rest}
    >
      {lead && <div className="shrink-0 font-semibold lg:w-32">{lead}</div>}
      <div className="flex min-w-0 flex-1 items-center gap-4">
        {picture}
        <div className="min-w-0 flex-1">
          <Heading className="type-card-title m-0 break-words text-ink">{title}</Heading>
          {children && <div className="mt-1 text-sm text-ink-2">{children}</div>}
        </div>
      </div>
      {facts && (
        <div className="flex flex-wrap items-center gap-2 text-sm text-ink-2 lg:w-44 lg:shrink-0 lg:flex-col lg:items-start lg:gap-1">
          {facts}
        </div>
      )}
      {actions && (
        <div className="flex flex-wrap items-center gap-2 lg:shrink-0 lg:justify-end">
          {actions}
        </div>
      )}
    </li>
  );
}
