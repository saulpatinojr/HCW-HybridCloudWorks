import React from 'react';
import { NavLink } from 'react-router';
import { useCurrentInView } from '@/hooks/useCurrentInView';
import { nameWithCount, pageCount, shownCount } from './counts';

/**
 * The Pages of the open Blade in one row at the top of the page, the public
 * site's own row of pages (`site-subnav`). A Blade with one Page has none.
 *
 * @param {object} props
 * @param {object | null} props.group the open Blade, cut to the role
 * @param {string} props.pathname
 * @param {object} props.counts the badge counts (useDashboardCounts)
 */
export default function BladePages({ group, pathname, counts }) {
  const row = useCurrentInView(pathname);
  if (!group || group.items.length < 2) return null;
  return (
    <div className="page-width pt-3 md:pt-4">
      <nav ref={row} aria-label={`${group.label} pages`} className="site-subnav">
        {group.items.map((item) => {
          const count = pageCount(item, counts);
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              title={item.description}
              aria-label={nameWithCount(item.label, count)}
            >
              {item.label}
              {count > 0 && (
                <span aria-hidden="true" className="ml-2 text-sm tabular-nums">
                  {shownCount(count)}
                </span>
              )}
            </NavLink>
          );
        })}
      </nav>
    </div>
  );
}
