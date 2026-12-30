/**
 * The admin portal's menu: the public site's own side bar and phone tabs
 * (styles/frame.css), filled with midnight blue, with the word Admin under the
 * logo. That fill and that word are what tell the portal from the site
 * (docs/standards/admin-design-system.md, "What marks it as Admin").
 *
 * One list, two shapes, as on the site: from 768px every Blade is in the bar,
 * and below that the first four are tabs beside Menu, which opens the drawer
 * with everything in it. A Blade opens its default Page (config/adminNav.js),
 * or the first Page the role can open when that is not one of them. The
 * Blade's Pages are then a row at the top of the page (BladePages.jsx).
 */
import React from 'react';
import { Link } from 'react-router';
import { Globe, LogOut, Menu, Moon, Search, Sun } from 'lucide-react';
import BrandLogo from '@/components/shared/BrandLogo';
import { currentFor } from '@/components/shared/siteNavItems';
import { landingItemFor, roleLabel } from '@/config/adminNav';
import { useOptionalTheme } from '@/context/ThemeContext';
import { bladeCount, nameWithCount, shownCount } from './counts';

/** How many Blades fit beside Menu in the phone's row of tabs. */
export const PHONE_TABS = 4;

/** An icon in its place on the bar, with what is waiting on its corner. */
function Mark({ icon: Icon, count = 0 }) {
  return (
    <span className="site-nav-mark relative">
      <Icon aria-hidden="true" />
      {count > 0 && (
        <span aria-hidden="true" className="admin-nav-count">
          {shownCount(count)}
        </span>
      )}
    </span>
  );
}

/** The theme switch: what a press turns on, in a word. Null where no theme is provided. */
function useThemeSwitch() {
  const theme = useOptionalTheme();
  if (!theme) return null;
  const dark = theme.theme === 'dark';
  return { toggle: theme.toggleTheme, Icon: dark ? Sun : Moon, word: dark ? 'Light' : 'Dark' };
}

/** The phone's top bar. From 768px the side bar holds all of this. */
export function AdminBar({ onSearch }) {
  const theme = useThemeSwitch();
  return (
    <div className="site-bar">
      <Link to="/admin" className="site-bar-home" aria-label="Admin home">
        <BrandLogo small className="size-9" />
        <span className="admin-tag">Admin</span>
      </Link>
      {theme && (
        <button
          type="button"
          className="site-bar-tool"
          onClick={theme.toggle}
          aria-label={`${theme.word} theme`}
        >
          <theme.Icon aria-hidden="true" />
        </button>
      )}
      <button type="button" className="site-bar-tool" onClick={onSearch} aria-label="Search">
        <Search aria-hidden="true" />
      </button>
    </div>
  );
}

/**
 * @param {object} props
 * @param {Array} props.groups the registry cut to the role (visibleNavFor)
 * @param {object | null} props.openGroup the Blade of the Page on screen
 * @param {string} props.pathname
 * @param {object} props.counts the badge counts (useDashboardCounts)
 * @param {string | null} props.role the signed-in role, said on Sign out
 * @param {() => void} props.onSearch
 * @param {() => void} props.onMenu opens the phone's drawer
 * @param {() => void} props.onSignOut
 */
export default function AdminNav({
  groups,
  openGroup,
  pathname,
  counts,
  role,
  onSearch,
  onMenu,
  onSignOut,
}) {
  const theme = useThemeSwitch();
  return (
    <nav aria-label="Admin" className="site-nav">
      <Link to="/admin" className="site-nav-home" aria-label="Admin home">
        <BrandLogo className="mx-auto size-15" />
        <span className="admin-tag mt-1">Admin</span>
      </Link>
      <ul>
        {groups.map((group, index) => {
          // A Blade with no Page to open is not drawn; the registry drops an
          // empty Blade before it gets here, so this is only a guard.
          const landing = landingItemFor(group);
          if (!landing) return null;
          const { to } = landing;
          const count = bladeCount(group, counts);
          return (
            <li key={group.id} className={index < PHONE_TABS ? undefined : 'hidden md:block'}>
              <Link
                to={to}
                title={group.description}
                aria-label={nameWithCount(group.label, count)}
                aria-current={currentFor(group === openGroup, to, pathname)}
                className="site-nav-item"
              >
                <Mark icon={group.icon} count={count} />
                {group.label}
              </Link>
            </li>
          );
        })}
        <li className="md:hidden">
          <button type="button" className="site-nav-item" onClick={onMenu} aria-haspopup="dialog">
            <Mark icon={Menu} />
            Menu
          </button>
        </li>
      </ul>
      <ul className="site-nav-tools">
        <li>
          <button
            type="button"
            className="site-nav-item"
            onClick={onSearch}
            aria-keyshortcuts="Meta+K Control+K"
          >
            <Mark icon={Search} />
            Search
          </button>
        </li>
        <li>
          <Link to="/" className="site-nav-item" title="Leave Admin and open the public site">
            <Mark icon={Globe} />
            Your site
          </Link>
        </li>
        {theme && (
          <li>
            <button type="button" className="site-nav-item" onClick={theme.toggle}>
              <Mark icon={theme.Icon} />
              <span>
                {theme.word}
                <span className="sr-only"> theme</span>
              </span>
            </button>
          </li>
        )}
        <li>
          <button
            type="button"
            className="site-nav-item"
            onClick={onSignOut}
            title={role ? `You're signed in. Your role: ${roleLabel(role)}` : undefined}
          >
            <Mark icon={LogOut} />
            Sign out
          </button>
        </li>
      </ul>
    </nav>
  );
}
