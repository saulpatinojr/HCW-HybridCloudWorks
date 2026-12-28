/**
 * PageHeader: every admin page opens the way a public page does (PageIntro):
 *
 *   Title (?)                                            [actions]
 *   One sentence that says what the page is for.
 *   [optional status line]
 *
 * THE TITLE IS THE REGISTRY'S LABEL (AP-F13, #937). The route resolves to its
 * entry in config/adminNav.js and the h1 is that entry's label, so the menu
 * and the heading cannot disagree. `title` is for a page the registry does not
 * name: a record's own title on /admin/editor/:id, an AddOn pane.
 * PageHeader.test.jsx holds every registry page to passing none.
 *
 * THE SENTENCE IS THE REGISTRY'S DESCRIPTION, the same one the menu shows on
 * hover, drawn as the lead under the title as on the public site (owner
 * decision 2026-12-28; from 2026-11-29 it was behind the question mark). The
 * `help` lines for a first-time user stay one press away, in the info card.
 */
import React, { useEffect } from 'react';
import { useLocation } from 'react-router';
import { navItemFor } from '@/config/adminNav';
import InfoCard from './InfoCard';

/**
 * @param {{
 *   title?: string,
 *   description?: React.ReactNode,
 *   status?: React.ReactNode,
 *   actions?: React.ReactNode,
 *   help?: Array<string | React.ReactNode>,
 *   helpTitle?: string,
 *   children?: React.ReactNode,
 * }} props
 */
export default function PageHeader({
  title: ownTitle,
  description,
  status,
  actions,
  help,
  helpTitle = 'How this works',
  children,
}) {
  const { pathname } = useLocation();
  const navItem = navItemFor(pathname);
  const title = ownTitle ?? navItem?.label ?? '';
  const lead = description ?? navItem?.description ?? '';
  const helpLines = Array.isArray(help) ? help : [];

  // The page's title is the document's title (WCAG 2.4.2; estate review
  // 2026-10-06, AP-F3). No admin page used Helmet, so the tab, the history
  // entry and the route announcer carried whatever the public site set last.
  // AdminLayout sets a registry fallback on every route; this is the page's
  // own, which wins because it commits later.
  useEffect(() => {
    if (title) document.title = `${title} · Admin`;
  }, [title]);

  return (
    // The site's stylesheet gives every <header> a background, a bottom line
    // and a blur (index.css, for the public site's own header). Behind a
    // Page title that drew a lighter strip in the light theme, so all three
    // are switched off here, as on the Health check cards (#2054, item 3).
    <header className="space-y-6 border-b-0 bg-transparent [-webkit-backdrop-filter:none] [backdrop-filter:none]">
      <div className="flex flex-wrap items-end justify-between gap-x-12 gap-y-6">
        <div className="min-w-0">
          {/* The title wraps and is never cut: on /admin/editor/:id it is the
              article's own title, and this is the one place that shows all of
              it. The question mark stays level with the first line. */}
          <div className="flex items-start gap-3">
            <h1 className="type-page-title m-0 min-w-0 break-words text-ink">{title}</h1>
            {helpLines.length > 0 && (
              // The margin is outside the card, which is placed against its own edge.
              <div className="mt-2 flex md:mt-4">
                <InfoCard label={`${helpTitle}: ${title}`}>
                  <p className="mb-2 font-semibold">{helpTitle}</p>
                  <ol className="m-0 list-decimal space-y-2 pl-4">
                    {helpLines.map((line, index) => (
                      <li key={index}>{line}</li>
                    ))}
                  </ol>
                </InfoCard>
              </div>
            )}
          </div>
          {lead && <p className="type-lead m-0 mt-3 text-ink-2">{lead}</p>}
          {status && <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">{status}</div>}
        </div>
        {/* The buttons wrap on a narrow screen rather than running off it
            (#2054): the box may shrink, and its row wraps. */}
        {actions && (
          <div className="flex min-w-0 max-w-full flex-wrap items-center gap-3">{actions}</div>
        )}
      </div>
      {children}
    </header>
  );
}
