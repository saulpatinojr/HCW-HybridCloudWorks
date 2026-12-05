/**
 * PageHeader — every admin page opens the same way (ADR 0033 UX requirements):
 *
 *   [icon] Title (?)                                     [actions]
 *   [optional status line]
 *
 * THE TITLE IS THE REGISTRY'S LABEL (AP-F13, #937). The route resolves to its
 * entry in config/adminNav.js and the h1 is that entry's label, so the menu
 * and the heading cannot disagree — seven pages had a title of their own
 * ("Content Queue" under the menu's "Review Queue", "Health Hub" under
 * "Health"). `title` is for a page the registry does not name: a record's own
 * title on /admin/editor/:id, an AddOn pane. PageHeader.test.jsx holds every
 * registry page to passing none. The icon defaults the same way.
 *
 * THE EXPLANATION IS ONE PRESS AWAY, NOT ON THE PAGE (#1951, owner decision
 * 2026-11-29). The sentence saying what the page is for (the registry's
 * description, the same one the menu shows on hover) and the `help` lines for
 * a first-time user used to sit under the title on every page, which cost
 * each page two or three rows before its content. They are now in the info
 * card the question mark beside the title opens (shared/InfoCard.jsx).
 *
 * The Blade's name above the title is drawn only on a phone: from `md` up the
 * shell's top bar already says "Blade / Page".
 */
import React, { useEffect } from 'react';
import { useLocation } from 'react-router';
import { navItemFor, navGroupFor } from '@/config/adminNav';
import InfoCard from './InfoCard';

/**
 * What the header shows: the page's own value where it gives one, the
 * registry entry's otherwise, and nothing off a route the registry does not
 * name (an AddOn pane passes everything itself).
 */
function fromRegistry(navItem, own) {
  const group = navItem ? navGroupFor(navItem) : null;
  return {
    title: own.title ?? navItem?.label ?? '',
    Icon: own.icon ?? navItem?.icon,
    purpose: own.description ?? navItem?.description ?? '',
    groupLabel: own.eyebrow ?? group?.label ?? '',
  };
}

/**
 * @param {{
 *   icon?: React.ComponentType<{className?: string}>,
 *   title?: string,
 *   description?: React.ReactNode,
 *   eyebrow?: string,
 *   status?: React.ReactNode,
 *   actions?: React.ReactNode,
 *   help?: Array<string | React.ReactNode>,
 *   helpTitle?: string,
 *   children?: React.ReactNode,
 * }} props
 */
export default function PageHeader({
  icon,
  title: ownTitle,
  description,
  eyebrow,
  status,
  actions,
  help,
  helpTitle = 'How this works',
  children,
}) {
  const { pathname } = useLocation();
  const { title, Icon, purpose, groupLabel } = fromRegistry(navItemFor(pathname), {
    title: ownTitle,
    icon,
    description,
    eyebrow,
  });
  const helpLines = Array.isArray(help) ? help : [];
  const hasInfo = Boolean(purpose) || helpLines.length > 0;
  // With help lines the button is named for them ("How this works: Health"),
  // without, for the page ("About Health").
  const infoLabel = helpLines.length > 0 ? `${helpTitle}: ${title}` : `About ${title}`;

  // The page's title is the document's title (WCAG 2.4.2; estate review
  // 2026-10-06, AP-F3). No admin page used Helmet, so the tab, the history
  // entry and the route announcer carried whatever the public site set last.
  // AdminLayout sets a registry fallback on every route; this is the page's
  // own, which wins because it commits later.
  useEffect(() => {
    if (title) document.title = `${title} · ContentForge`;
  }, [title]);

  return (
    // The site's stylesheet gives every <header> a background, a bottom line
    // and a blur (index.css, for the public site's own header). Behind a
    // Page title that drew a lighter strip in the light theme, so all three
    // are switched off here, as on the Health check cards (#2054, item 3).
    <header className="space-y-3 border-b-0 bg-transparent [-webkit-backdrop-filter:none] [backdrop-filter:none]">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          {groupLabel && (
            <p className="mb-0 text-xs font-semibold uppercase tracking-widest text-muted-foreground md:hidden">
              {groupLabel}
            </p>
          )}
          {/* The title wraps and is never cut: on /admin/editor/:id it is the
              article's own title, and this is the one place that shows all of
              it. The question mark stays level with the first line. */}
          <div className="flex items-start gap-2">
            <h1 className="flex min-w-0 items-start gap-2 text-2xl font-bold tracking-tight">
              {Icon && <Icon className="mt-1 h-6 w-6 shrink-0 text-primary" aria-hidden="true" />}
              <span className="min-w-0 break-words">{title}</span>
            </h1>
            {hasInfo && (
              <InfoCard label={infoLabel} className="mt-1">
                {purpose && <p className="mb-0">{purpose}</p>}
                {helpLines.length > 0 && (
                  <>
                    <p className="mb-1 mt-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground first:mt-0">
                      {helpTitle}
                    </p>
                    <ol className="m-0 list-none space-y-1 p-0">
                      {helpLines.map((line, index) => (
                        <li key={index} className="flex gap-2">
                          <span className="shrink-0 font-mono text-xs leading-relaxed text-muted-foreground">
                            {index + 1}.
                          </span>
                          <span>{line}</span>
                        </li>
                      ))}
                    </ol>
                  </>
                )}
              </InfoCard>
            )}
          </div>
          {status && <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">{status}</div>}
        </div>
        {/* The buttons wrap on a narrow screen rather than running off it
            (#2054): the box may shrink, and its row wraps. */}
        {actions && (
          <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">{actions}</div>
        )}
      </div>
      {children}
    </header>
  );
}
