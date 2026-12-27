import React from 'react';
import { Link } from 'react-router';
import BrandLogo from '@/components/shared/BrandLogo';
import { useOptionalTheme } from '@/context/ThemeContext';
import { staticRoutes } from '@/lib/routeFactory';
import { SITE_PLACES, currentFor, placeFor } from './siteNavItems';

/** 24px line drawings, one line weight, in the colour of the words beside them. */
const DRAWINGS = {
  designs: (
    <>
      <rect x="9" y="3" width="6" height="5" rx="1" />
      <rect x="3" y="16" width="6" height="5" rx="1" />
      <rect x="15" y="16" width="6" height="5" rx="1" />
      <path d="M12 8v4M6 16v-4h12v4" />
    </>
  ),
  learn: (
    <path d="M3 5h6a3 3 0 0 1 3 3v12a3 3 0 0 0-3-3H3zM21 5h-6a3 3 0 0 0-3 3v12a3 3 0 0 1 3-3h6z" />
  ),
  articles: (
    <>
      <rect x="4" y="3" width="16" height="18" rx="2" />
      <path d="M8 8h8M8 12h8M8 16h5" />
    </>
  ),
  tools: (
    <>
      <path d="M4 7h9M17 7h3M4 17h3M11 17h9" />
      <circle cx="15" cy="7" r="2" />
      <circle cx="9" cy="17" r="2" />
    </>
  ),
  about: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21c1-5 4-7 8-7s7 2 8 7" />
    </>
  ),
  search: (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="M16 16l5 5" />
    </>
  ),
  theme: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 3v18M12 8h7M12 12h9M12 16h7" />
    </>
  ),
};

function Drawing({ name }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {DRAWINGS[name]}
    </svg>
  );
}

/**
 * The word for the theme a press would turn on. Both words are in the page
 * and the stylesheet shows one, as ProviderLogo does with its two files: a
 * word chosen here would be the pre-renderer's, not the reader's, and React
 * would throw the pre-rendered page away over the difference.
 */
function OtherTheme() {
  return (
    <>
      <span className="dark:hidden">Dark</span>
      <span className="hidden dark:inline">Light</span>
    </>
  );
}

/** The phone's top bar. From 768px the side bar holds all of this. */
export function SiteBar({ onSearch }) {
  const theme = useOptionalTheme();
  return (
    <div className="site-bar">
      <Link to={staticRoutes.home} className="site-bar-home">
        <BrandLogo small className="size-9 shrink-0" />
        Hybrid Cloud Works
      </Link>
      {theme && (
        <button type="button" className="site-bar-tool" onClick={theme.toggleTheme}>
          <Drawing name="theme" />
          <span className="sr-only">
            <OtherTheme /> theme
          </span>
        </button>
      )}
      <button type="button" className="site-bar-tool" onClick={onSearch} aria-label="Search">
        <Drawing name="search" />
      </button>
    </div>
  );
}

/**
 * The site's one menu: a bar beside the page, or a row of tabs at the foot
 * of a phone's screen (styles/frame.css draws both from this one list).
 */
export default function SiteNav({ pathname, provider, onSearch }) {
  const theme = useOptionalTheme();
  const place = placeFor(pathname, provider);
  return (
    <nav aria-label="Main" className="site-nav">
      <Link
        to={staticRoutes.home}
        className="site-nav-home"
        aria-label="Hybrid Cloud Works home"
        aria-current={pathname === staticRoutes.home ? 'page' : undefined}
      >
        <BrandLogo className="size-15" />
      </Link>
      <ul>
        {SITE_PLACES.map(({ id, label, path }) => (
          <li key={id}>
            <Link
              to={path}
              className="site-nav-item"
              aria-current={currentFor(id === place, path, pathname)}
            >
              <span className="site-nav-mark">
                <Drawing name={id} />
              </span>
              {label}
            </Link>
          </li>
        ))}
      </ul>
      <ul className="site-nav-tools">
        <li>
          <button
            type="button"
            className="site-nav-item"
            onClick={onSearch}
            aria-keyshortcuts="Meta+K Control+K"
          >
            <span className="site-nav-mark">
              <Drawing name="search" />
            </span>
            Search
          </button>
        </li>
        {theme && (
          <li>
            <button type="button" className="site-nav-item" onClick={theme.toggleTheme}>
              <span className="site-nav-mark">
                <Drawing name="theme" />
              </span>
              <span>
                <OtherTheme />
                <span className="sr-only"> theme</span>
              </span>
            </button>
          </li>
        )}
      </ul>
    </nav>
  );
}
