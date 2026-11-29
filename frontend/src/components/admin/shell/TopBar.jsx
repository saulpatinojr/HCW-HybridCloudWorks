/**
 * The admin top bar: where you are (Blade / Page), your role, and the light
 * or dark switch. It sits above the scrolling column, so it never scrolls
 * away. From `md` up only; a phone has its own slim bar with the menu button.
 */
import React from 'react';
import { Moon, Sun } from 'lucide-react';
import { roleLabel } from '@/config/adminNav';
import { useOptionalTheme } from '@/context/ThemeContext';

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

/**
 * @param {object} props
 * @param {string} [props.bladeLabel] the open Page's Blade, where the registry names one
 * @param {string} [props.pageLabel] the open Page
 * @param {string | null} props.role the signed-in role
 */
export default function TopBar({ bladeLabel, pageLabel, role }) {
  return (
    <div
      data-admin-topbar=""
      className="hidden h-12 shrink-0 items-center justify-between gap-4 border-b border-border bg-card px-6 md:flex"
    >
      <div className="flex min-w-0 items-center gap-3">
        <p className="mb-0 shrink-0 text-sm font-semibold tracking-tight">ContentForge</p>
        {pageLabel && (
          <p className="mb-0 flex min-w-0 items-center gap-2 text-sm text-muted-foreground">
            <span aria-hidden="true">/</span>
            {bladeLabel && bladeLabel !== pageLabel && (
              <>
                <span className="truncate">{bladeLabel}</span>
                <span aria-hidden="true">/</span>
              </>
            )}
            <span className="truncate font-medium text-foreground">{pageLabel}</span>
          </p>
        )}
      </div>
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
