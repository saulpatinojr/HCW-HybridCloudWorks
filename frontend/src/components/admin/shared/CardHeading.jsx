/**
 * CardHeading: the top of a card. Its icon, its short title, the question
 * mark that explains it, and at most one action.
 *
 *   [icon] Change history (?)  [badge]                    [Refresh]
 *
 * The admin design system (docs/standards/admin-design-system.md, "Wording")
 * keeps explanations off the page: a card shows its label, its figure or
 * state and one action, and the sentence that explains it is one press away
 * in an info card (InfoCard.jsx). Before #1951 each card on the Platform
 * Pages had a grey paragraph under its title. This component is that title
 * with the paragraph moved behind the question mark, written once so every
 * card lines up the same way.
 *
 * `children` is what the info card says. Leave it out and no question mark
 * is drawn. The title is cut on one line with the whole of it in `title`
 * when it is a plain string, so a long one never pushes the action off the
 * card.
 *
 * A section inside a card (a smaller heading, not a card's own) uses
 * `SectionHeading` below: the same row, with a real `h3` and smaller text.
 */
import React from 'react';
import { CardHeader, CardTitle } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import InfoCard from './InfoCard';

/** The words the question mark is named with: "About Change history". */
const aboutLabel = (about, title) => `About ${about ?? (typeof title === 'string' ? title : '')}`;

/** The question mark, when there is something to say. */
function Explanation({ about, title, children }) {
  if (!children) return null;
  return <InfoCard label={aboutLabel(about, title).trim()}>{children}</InfoCard>;
}

/**
 * @param {object} props
 * @param {React.ComponentType<{className?: string}>} [props.icon]
 * @param {React.ReactNode} props.title three words at most
 * @param {string} [props.about] names the question mark when `title` is not a plain string
 * @param {React.ReactNode} [props.badge] a small mark beside the title (a vendor badge, a count)
 * @param {React.ReactNode} [props.actions] the card's one action, on the right
 * @param {string} [props.className] extra classes for the header row
 * @param {string} [props.iconClassName] extra classes for the icon
 * @param {string} [props.titleClassName] extra classes for the title, such as its size
 * @param {React.ReactNode} [props.children] what the info card says
 */
export default function CardHeading({
  icon: Icon,
  title,
  about,
  badge,
  actions,
  className,
  iconClassName,
  titleClassName,
  children,
}) {
  return (
    <CardHeader
      className={cn(
        'flex flex-row flex-wrap items-center justify-between gap-x-4 gap-y-2 space-y-0 pb-4',
        className
      )}
    >
      {/* `min-h-6` is the question mark's height, so a heading with one and a
          heading without sit on the same line in a row of cards. */}
      <div className="flex min-h-6 min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        {/* The title and its question mark stay together on one line. On a
            narrow screen the badge moves to a line of its own before the
            title is cut. */}
        <div className="flex min-w-0 items-center gap-2">
          <CardTitle
            className={cn('type-card-title flex min-w-0 items-center gap-2', titleClassName)}
          >
            {Icon && <Icon className={cn('h-5 w-5 shrink-0', iconClassName)} aria-hidden="true" />}
            {/* The card title's own line height is 1, which with `truncate`
                (it hides what overflows) cut the tails off g, p and y. */}
            <span
              className="truncate leading-normal"
              title={typeof title === 'string' ? title : undefined}
            >
              {title}
            </span>
          </CardTitle>
          <Explanation about={about} title={title}>
            {children}
          </Explanation>
        </div>
        {badge}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </CardHeader>
  );
}

/**
 * A heading for a section inside a card or a tab, with the same question
 * mark. `id` goes on the heading, so a section can be labelled by it.
 *
 * @param {object} props
 * @param {React.ReactNode} props.title
 * @param {string} [props.about]
 * @param {string} [props.id]
 * @param {'h2' | 'h3' | 'h4'} [props.as]
 * @param {React.ReactNode} [props.aside] plain words beside the title, such as a count
 * @param {string} [props.className] extra classes for the heading
 * @param {React.ReactNode} [props.children] what the info card says
 */
export function SectionHeading({
  title,
  about,
  id,
  as: Heading = 'h3',
  aside,
  className,
  children,
}) {
  return (
    <div className="flex min-w-0 items-center gap-2">
      <Heading id={id} className={cn('type-card-title m-0 min-w-0', className)}>
        {title}
        {aside}
      </Heading>
      <Explanation about={about} title={title}>
        {children}
      </Explanation>
    </div>
  );
}
