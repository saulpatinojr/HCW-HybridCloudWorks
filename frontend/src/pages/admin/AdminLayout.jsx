import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router';
import { signOutUser } from '@/lib/entraAuth';
import { NAV_GROUPS, navItemFor, visibleNavFor } from '@/config/adminNav';
import AdminMenu from '@/components/admin/shell/AdminMenu';
import AdminNav, { AdminBar } from '@/components/admin/shell/AdminNav';
import BladePages from '@/components/admin/shell/BladePages';
import { useAdminRole } from '@/hooks/useAdminRole';
import { useBrainAccess } from '@/hooks/useBrainAccess';
import CommandPalette from '@/components/admin/CommandPalette';
import useDashboardCounts from '@/hooks/useDashboardCounts';
// Static, not lazy (AP-F12, #936): a toast fired before a lazy toaster's chunk
// arrived expired unseen. This shell is the only place toasts are shown, and
// leaving it strands none: a toast's clock is the store's (use-toast.js), so
// one on screen when the shell unmounts still expires on time, unseen.
import { Toaster } from '@/components/ui/toaster';
// The sign-in pop-up for calendar alerts. A gate, not the pop-up: it loads the
// pop-up lazily, only for an editor or above, and a failure to load it renders
// nothing, so it can never cost an admin the portal (components/admin/calendar-alerts).
import CalendarAlertsGate from '@/components/admin/calendar-alerts/CalendarAlertsGate';
import useOutlookNudge from '@/components/admin/calendar/useOutlookNudge';

// The menu is the navigation registry (config/adminNav.js, ADR 0033 §3):
// groups, items, routes and the one-line description each item shows on
// hover. Nothing about the menu's content lives in this file; this file is
// the shell: the menu (components/admin/shell), the live badges, the search
// and Sign out.
//
// Re-exported so the nav-order tests and the dashboard read the same list.
export { NAV_GROUPS };

/** What every admin page's document title ends with. */
export const ADMIN_TITLE_SUFFIX = 'Admin';

/**
 * The shell every admin route renders inside: the menu, cut to the signed-in
 * role so a page the server would refuse is never offered, the page, and the
 * toasts it fires.
 */
export default function AdminLayout() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  // The phone's drawer. Every link in it closes it, so a tap on a menu item
  // lands on the page rather than on the menu over it.
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const openSearch = useCallback(() => setSearchOpen(true), []);
  // One snapshot for every badge, re-read on each route change so a page the
  // user just left (approve, publish, reject) is reflected in the menu.
  const { counts } = useDashboardCounts({ refetchOnNavigate: true });
  // The menu is the registry cut to the role the guard verified (AP-F4,
  // #928): a viewer sees what a viewer can open.
  const role = useAdminRole();
  useOutlookNudge(role);
  const { enabled: brainEnabled } = useBrainAccess();
  const groups = useMemo(() => visibleNavFor(role, { brain: brainEnabled }), [role, brainEnabled]);

  // The Blade of the Page in the address, read from the menu already cut to
  // the role: a Page the role cannot open marks nothing.
  const page = navItemFor(pathname);
  const openGroup = groups.find((group) => group.items.includes(page)) ?? null;

  // Every admin route has a title (WCAG 2.4.2; estate review 2026-10-06,
  // AP-F3). PageHeader sets the page's own; this is the fallback for a route
  // without one, from the registry's label, so the tab, the history entry and
  // the route announcer (ScrollToTop) never carry the previous page's name.
  useEffect(() => {
    const item = navItemFor(pathname);
    document.title = item ? `${item.label} · ${ADMIN_TITLE_SUFFIX}` : ADMIN_TITLE_SUFFIX;
  }, [pathname]);

  const handleSignOut = async () => {
    try {
      await signOutUser();
      navigate('/');
    } catch (err) {
      console.error('Sign-out error:', err);
    }
  };

  // THE MENU NEVER SCROLLS AWAY (#566). The shell is exactly one viewport tall
  // (`h-dvh overflow-hidden`), so the window has nothing to scroll; the content
  // column `#admin-main` is the scroll container, and the bar beside it
  // scrolls on its own when it is taller than the screen. `dvh`, not `vh`: on
  // mobile browsers `100vh` is the height with the toolbar hidden.
  //
  // `#admin-main` is a div, not a `<main>`: App.jsx already wraps every route
  // in `<main id="main-content">`, and two nested main landmarks is one too
  // many. ScrollToTop resets this container's scroll on route change.
  //
  // ONE SCROLL BAR (owner report, 2026-12-05). `relative` makes `#admin-main`
  // the box that positioned content inside a Page is placed in. Without it a
  // hidden screen-reader label (`sr-only`, which is `position: absolute`) far
  // down a Page was placed against App.jsx's outer box instead, made the
  // window taller than the screen and gave it a second scroll bar (Labs did,
  // by 267 pixels). index.css also stops the window drawing its always-on
  // bar on admin Pages.
  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-page">
      <AdminBar onSearch={openSearch} />
      <AdminNav
        groups={groups}
        openGroup={openGroup}
        pathname={pathname}
        counts={counts}
        role={role}
        onSearch={openSearch}
        onMenu={() => setMenuOpen(true)}
        onSignOut={handleSignOut}
      />
      <AdminMenu
        open={menuOpen}
        onOpenChange={setMenuOpen}
        groups={groups}
        counts={counts}
        role={role}
        onSignOut={handleSignOut}
      />
      {/* Room at the foot for the phone's tabs, and at the side for the bar (frame.css). */}
      <div
        id="admin-main"
        className="relative min-h-0 flex-1 scroll-pb-24 overflow-y-auto pb-24 md:scroll-pb-0 md:pb-16"
      >
        <BladePages group={openGroup} pathname={pathname} counts={counts} />
        <div className="page-width pt-6 md:pt-8">
          <Outlet />
        </div>
      </div>
      <CommandPalette open={searchOpen} onOpenChange={setSearchOpen} />
      <Toaster />
      <CalendarAlertsGate />
    </div>
  );
}
