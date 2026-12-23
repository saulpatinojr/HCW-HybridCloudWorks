/**
 * The admin top bar: where you are (brand / Blade / Page), your role, and the
 * light or dark switch. Every step of the path is a link (owner request
 * 2026-12-23): the brand opens the Dashboard; the Blade, which has no screen
 * of its own, opens its first Page the role can open; the Page opens itself
 * afresh, without the tab or record the address was carrying. It sits above the scrolling column, so it never scrolls
 * away. From `md` up only; a phone has its own slim bar with the menu button.
 */
import React from 'react';
import { Link } from 'react-router';
import { Moon, Sun } from 'lucide-react';
import { roleLabel } from '@/config/adminNav';
import { useOptionalTheme } from '@/context/ThemeContext';
import { isPlainClick } from './clicks';

/**
 * The light or dark switch. It changes the same saved choice the public site
 * reads (context/ThemeContext.jsx). Drawn only where that provider is above,
 * so the shell still renders on its own in a test.
 */
export function ThemeToggle({ className = '' }) {
  const theme = useOptionalTheme();
  if (!theme) return null;
  const dark = theme.theme === 'dark';
  const Icon = dark ? Sun : Moon;
  return (
    <button
      type="button"
      onClick={theme.toggleTheme}
      aria-label={dark ? 'Use light theme' : 'Use dark theme'}
      className={`rounded-md p-2 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none ${className}`}
    >
      <Icon className="h-4 w-4" aria-hidden="true" />
    </button>
  );
}

const CRUMB =
  'truncate rounded-sm hover:text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary';

/** The steps from the brand to the open Page; a Blade named like its Page is left out. */
function crumbsFor(blade, page) {
  const crumbs = [{ label: 'ContentForge', to: '/admin', title: 'Open the Dashboard' }];
  if (!page) return crumbs;
  const first = blade?.items[0];
  if (first && blade.label !== page.label) {
    crumbs.push({ label: blade.label, to: first.to, title: `Open ${first.label}`, item: first });
  }
  crumbs.push({ label: page.label, to: page.to, title: `Open ${page.label}`, item: page });
  return crumbs;
}

function Breadcrumb({ blade, page, onPageChosen }) {
  const crumbs = crumbsFor(blade, page);
  return (
    <nav aria-label="Breadcrumb" className="min-w-0">
      <ol className="m-0 flex min-w-0 list-none items-center gap-2 p-0 text-sm text-muted-foreground">
        {crumbs.map(({ label, to, title, item }, index) => {
          const brand = index === 0;
          const last = !brand && index === crumbs.length - 1;
          const look = brand ? 'font-semibold tracking-tight' : 'font-medium';
          return (
            <li
              key={`${index}-${label}`}
              className={`flex items-center gap-2 ${brand ? 'shrink-0' : 'min-w-0'}`}
            >
              {!brand && <span aria-hidden="true">/</span>}
              <Link
                to={to}
                title={title}
                aria-current={last ? 'page' : undefined}
                // A plain click only, as on the rail: Ctrl-click opens a new browser tab.
                onClick={(event) => {
                  if (item && isPlainClick(event)) onPageChosen?.(item);
                }}
                className={`${CRUMB} ${brand || last ? `text-foreground ${look}` : ''}`}
              >
                {label}
              </Link>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/**
 * @param {object} props
 * @param {{ label: string, items: object[] } | null} [props.blade] the open Page's Blade, cut to the role
 * @param {object | null} [props.page] the open Page's registry entry
 * @param {(item: object) => void} [props.onPageChosen] a Page's link was chosen, as on the rail
 * @param {string | null} props.role the signed-in role
 */
export default function TopBar({ blade, page, onPageChosen, role }) {
  return (
    <div
      data-admin-topbar=""
      className="hidden h-12 shrink-0 items-center justify-between gap-4 border-b border-border bg-card px-6 md:flex"
    >
      <Breadcrumb blade={blade} page={page} onPageChosen={onPageChosen} />
      <div className="flex shrink-0 items-center gap-3">
        {role && (
          <p className="mb-0 font-mono text-xs text-muted-foreground">
            Your role: {roleLabel(role)}
          </p>
        )}
        <ThemeToggle />
      </div>
    </div>
  );
}
