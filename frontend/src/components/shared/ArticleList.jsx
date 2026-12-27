import React from 'react';
import { Link } from 'react-router';
import ArticleCover from '@/components/shared/ArticleCover';

/**
 * Articles as rows: the title is the way in, the date stands at the end of
 * the row. An item opens a page of this app with `to`, and an address the
 * server gave with `href`. An item with a `cover` has its picture first: its
 * own, or a drawn one in its provider's colours.
 *
 * @param {object} props
 * @param {Array<{key: string, title: string, to?: string, href?: string, text?: string, note?: React.ReactNode, cover?: {src?: string, provider?: string, category?: string}, date?: string, dateTime?: string}>} props.items
 */
export default function ArticleList({ items }) {
  return (
    <ol className="overflow-hidden rounded-xl border bg-card">
      {items.map((item, place) => {
        const row = (
          <>
            {item.cover && (
              <span className="aspect-[1200/630] w-28 shrink-0 self-start overflow-hidden rounded-md bg-soft md:w-44">
                <ArticleCover title={item.title} place={place} loading="lazy" {...item.cover} />
              </span>
            )}
            <span className="min-w-0 md:grow">
              <span className="type-card-title block text-ink group-hover:underline group-hover:decoration-1 group-hover:underline-offset-4">
                {item.title}
              </span>
              {item.text && (
                <span className="mt-1 line-clamp-2 block max-w-[70ch] text-ink-2">{item.text}</span>
              )}
            </span>
            <span className="flex shrink-0 flex-wrap items-center gap-x-3 text-sm text-ink-2 md:flex-col md:items-end">
              {item.date && <time dateTime={item.dateTime}>{item.date}</time>}
              {item.note && <span>{item.note}</span>}
            </span>
          </>
        );
        const className =
          'group flex flex-col gap-2 px-6 py-4 text-ink no-underline hover:bg-low md:flex-row md:items-start md:justify-between md:gap-6 md:px-8 md:py-6';
        return (
          <li key={item.key} className="border-b last:border-b-0">
            {item.href ? (
              <a href={item.href} className={className}>
                {row}
              </a>
            ) : (
              <Link to={item.to} className={className}>
                {row}
              </Link>
            )}
          </li>
        );
      })}
    </ol>
  );
}
