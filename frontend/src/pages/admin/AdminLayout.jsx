import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react';
import { Link, Outlet, NavLink, useNavigate, useLocation } from 'react-router';
import { ArrowLeft, LogOut, Menu } from 'lucide-react';
import { signOutUser } from '@/lib/entraAuth';
import { NAV_GROUPS, navGroupFor, navItemFor, roleLabel, visibleNavFor } from '@/config/adminNav';
import { pageHasTabs, tabsForPage } from '@/config/adminTabs';
import AdminRail, { bladeCount } from '@/components/admin/shell/AdminRail';
import TabSidebar, { SidebarTabsContext } from '@/components/admin/shell/TabSidebar';
import TopBar, { ThemeToggle } from '@/components/admin/shell/TopBar';
import { initialRailView, railViewReducer } from '@/components/admin/shell/railView';
import { useAdminRole } from '@/hooks/useAdminRole';
import { useBrainAccess } from '@/hooks/useBrainAccess';
import BrandLogo from '@/components/shared/BrandLogo';
import CommandPalette from '@/components/admin/CommandPalette';
import useDashboardCounts from '@/hooks/useDashboardCounts';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
// Static, not lazy (AP-F12, #936): a toast fired before a lazy toaster's chunk
// arrived expired unseen. This shell is the only place toasts are shown, and
// leaving it strands none: a toast's clock is the store's (use-toast.js), so
// one on screen when the shell unmounts still expires on time, unseen.
import { CardSize } from '@/components/ui/card';
import { Toaster } from '@/components/ui/toaster';
// The sign-in pop-up for calendar alerts. A gate, not the pop-up: it loads the
// pop-up lazily, only for an editor or above, and a failure to load it renders
// nothing, so it can never cost an admin the portal (components/admin/calendar-alerts).
import CalendarAlertsGate from '@/components/admin/calendar-alerts/CalendarAlertsGate';

// The menu is the navigation registry (config/adminNav.js, ADR 0033 §3):
// groups, items, routes and the one-line description each item shows on
// hover. Nothing about the menu's content lives in this file; this file is
// the shell: the drill-down rail and the Tabs sidebar (components/admin/shell),
// the top bar, the phone drawer, the live badges and Sign Out.
//
// Re-exported so the nav-order tests and the dashboard read the same list.
export { NAV_GROUPS };

/** The document title an admin page carries when it sets none of its own. */
export const ADMIN_TITLE_SUFFIX = 'ContentForge';

// ── Helpers ───────────────────────────────────────────────────────────────────

/** One Page in the phone drawer: icon, label and its waiting count. */
function NavItem({ to, icon: Icon, label, description, end, badgeKey, counts, onNavigate }) {
  const count = badgeKey ? (counts?.[badgeKey] ?? 0) : 0;
  const shown = count > 99 ? '99+' : String(count);
  // The count is part of the link's name ("Review Queue, 3 waiting"), not a
  // label on a span: a span with no role is not reliably announced (estate
  // review 2026-10-06, AP-F2), and the badge itself is then decoration.
  const name = count > 0 ? `${label}, ${count} waiting` : label;

  return (
    <NavLink
      to={to}
      end={end}
      title={description}
      aria-label={name}
      onClick={onNavigate}
      className={({ isActive }) =>
        `flex items-center gap-3 rounded-full px-4 py-3 text-sm font-medium transition-colors motion-reduce:transition-none ${
          isActive
            ? 'bg-soft text-on-soft'
            : 'text-muted-foreground hover:bg-muted hover:text-foreground'
        }`
      }
    >
      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="flex-1 truncate">{label}</span>
      {count > 0 && (
        <span
          className="ml-auto flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-primary px-2 text-xs tabular-nums font-semibold text-primary-foreground"
          aria-hidden="true"
        >
          {shown}
        </span>
      )}
    </NavLink>
  );
}

/**
 * The Blades and their Pages, as the phone drawer lists them: every label as
 * text, because a phone has no hover. `groups` is the registry already
 * filtered to the signed-in role (visibleNavFor, AP-F4): an item the server
 * would refuse is not drawn.
 */
function NavGroups({ groups, counts, onNavigate }) {
  return (
    <>
      {groups.map((group, index) => (
        <div key={group.id} className="space-y-0.5">
          {index > 0 && (
            <p
              className="mb-1 px-4 text-sm font-semibold text-foreground select-none"
              title={group.description}
            >
              {group.label}
            </p>
          )}
          {group.items.map((item) => (
            <NavItem key={item.to} {...item} counts={counts} onNavigate={onNavigate} />
          ))}
        </div>
      ))}
    </>
  );
}

/** Back to Site and Sign Out, at the foot of the phone drawer. */
function DrawerFooter({ onSignOut, onNavigate }) {
  return (
    <div className="border-t border-border px-2 py-3 space-y-0.5 shrink-0">
      <NavLink
        to="/"
        onClick={onNavigate}
        className="flex items-center gap-3 rounded-full px-4 py-2 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
      >
        <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
        Back to Site
      </NavLink>
      <button
        type="button"
        onClick={onSignOut}
        className="w-full flex items-center gap-3 rounded-full px-4 py-2 text-sm font-medium text-muted-foreground hover:bg-destructive/10 hover:text-destructive transition-colors"
      >
        <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
        Sign Out
      </button>
    </div>
  );
}

/** How many Blades fit beside Menu in the phone's row of tabs. */
const PHONE_TABS = 4;

/**
 * The phone's tabs, over the foot of the screen, under the thumb, as on the
 * public site: the first Blades of the registry, each opening its first Page,
 * and `children`, the button that opens the drawer with everything in it.
 */
function PhoneTabs({ groups, openGroup, counts, children }) {
  return (
    <nav className="admin-tabs md:hidden" aria-label="Main places">
      <ul className="m-0 list-none p-0">
        {groups.slice(0, PHONE_TABS).map((group) => {
          const { icon: Icon, label } = group;
          const count = bladeCount(group, counts);
          return (
            <li key={group.id}>
              <Link
                to={group.items[0].to}
                aria-label={count > 0 ? `${label}, ${count} waiting` : label}
                aria-current={group === openGroup ? 'true' : undefined}
                className="site-nav-item"
              >
                <span className="site-nav-mark">
                  <Icon aria-hidden="true" />
                </span>
                {label}
              </Link>
            </li>
          );
        })}
        <li>{children}</li>
      </ul>
    </nav>
  );
}

/**
 * Marks <html> while the admin shell is on screen, so the neutral admin
 * palette in index.css (`:root[data-admin]`) applies to the Pages and to the
 * dialogs and toasts drawn at the end of <body>, and stops applying the
 * moment the admin leaves for the public site.
 */
function useAdminPalette() {
  // Before paint, so the portal is never drawn for a frame in the public colours.
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-admin', '');
    return () => root.removeAttribute('data-admin');
  }, []);
}

// ── Main Layout ───────────────────────────────────────────────────────────────

/** The shell every admin route renders inside: the menu, cut to the signed-in role so a page the server would refuse is never offered, the page, and the toasts it fires. */
function AdminShell() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  // The phone drawer. Every link in it closes it on click (onNavigate), so
  // a tap on a menu item lands on the page rather than on the menu over it.
  const [drawerOpen, setDrawerOpen] = useState(false);
  // One snapshot for every badge, re-read on each route change so a page the
  // user just left (approve, publish, reject) is reflected in the menu.
  const { counts } = useDashboardCounts({ refetchOnNavigate: true });
  // The menu is the registry cut to the role the guard verified (AP-F4,
  // #928): a viewer sees what a viewer can open, and the role itself is
  // printed in the top bar so the cut is explained rather than mysterious.
  const role = useAdminRole();
  const { enabled: brainEnabled } = useBrainAccess();
  const groups = useMemo(() => visibleNavFor(role, { brain: brainEnabled }), [role, brainEnabled]);

  // Where the address is in the registry: the Page, its Blade, and whether
  // the Page has Tabs for the second sidebar.
  // Read from `groups`, the menu already cut to the role: a Page the role
  // cannot open gets no Tabs sidebar and no name in the top bar, the same as
  // it gets no link on the rail (AP-F4).
  const routeItem = navItemFor(pathname);
  const visibleBlade = routeItem
    ? (groups.find((group) => group.items.includes(routeItem)) ?? null)
    : null;
  const page = visibleBlade ? routeItem : null;
  const blade = page ? navGroupFor(page) : null;
  const bladeId = blade?.id ?? null;
  const hasTabs = pageHasTabs(page?.id);
  // A Blade with one Page the role can open has nothing to drill into.
  const drillable = (visibleBlade?.items.length ?? 0) > 1;
  const [rail, dispatch] = useReducer(
    railViewReducer,
    { bladeId, hasTabs, drillable },
    initialRailView
  );
  // A new Page pins its Blade and opens its Tabs. Keyed on the path, so
  // changing a tab (the query string) does not reopen a sidebar Back closed.
  useEffect(() => {
    dispatch({ type: 'routeChanged', bladeId, hasTabs, drillable });
  }, [pathname, bladeId, hasTabs, drillable]);
  const showTabs = Boolean(page && hasTabs && rail.tabsOpen);
  // The open Page's tab bar registers its own `onSelect` here (HubTabs), and
  // the Tabs sidebar calls it, so both change the tab the same way.
  const selectRef = useRef(null);
  const registerSelect = useCallback((onSelect) => {
    selectRef.current = onSelect;
    return () => {
      if (selectRef.current === onSelect) selectRef.current = null;
    };
  }, []);
  const sidebarTabs = useMemo(
    () => (showTabs ? { tabs: tabsForPage(page.id), registerSelect } : null),
    [showTabs, page, registerSelect]
  );

  // Where keyboard focus goes after a drill step. Each step removes the
  // control that was pressed, so the rail is told what to focus next.
  const [focus, setFocus] = useState({ target: null, tick: 0 });
  const focusRail = (target) => setFocus((f) => ({ target, tick: f.tick + 1 }));
  const selectBlade = (id) => {
    dispatch({ type: 'selectBlade', bladeId: id });
    focusRail('back');
  };
  const railBack = () => {
    // Mirrors the reducer: closing the Tabs leaves Back where it is (it keeps
    // focus by itself); returning to every Blade focuses the Blade just left.
    const closesTabs = rail.tabsOpen;
    dispatch({ type: 'back' });
    if (!closesTabs) focusRail(`blade:${rail.bladeId}`);
  };
  const closeTabs = () => {
    dispatch({ type: 'closeTabs' });
    focusRail('back');
  };
  // The link of the Page already on screen: the address will not change, so
  // this is what reopens Tabs that Back had closed.
  const pageChosen = (item) => {
    if (item === page) dispatch({ type: 'openTabs' });
  };

  useAdminPalette();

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

  const closeDrawer = () => setDrawerOpen(false);

  // FULL VIEWPORT HEIGHT below, not `calc(100vh-4rem)`. That 4rem was
  // reserving room for the site header — and App.jsx renders it as
  // `{!isAdminRoute && <Header />}`, so on every admin route there is no
  // header to reserve for. The Footer is suppressed the same way.
  //
  // THE SIDEBAR NEVER SCROLLS AWAY (#566). The shell is exactly one viewport
  // tall (`h-dvh overflow-hidden`), so the window has nothing to scroll; the
  // content column `#admin-main` is the scroll container and the aside stays
  // put, with its nav list scrolling on its own when the menu is taller than
  // the screen. `dvh`, not `vh`: on mobile browsers `100vh` is the height with
  // the toolbar hidden, which would push Sign Out under the toolbar.
  //
  // TWO SHELLS, ONE REGISTRY (estate review 2026-10-06, AP-F1). Below `md`
  // the rail is not rendered at all: a 64 px column that cannot be dismissed
  // left a 375 px phone about 263 px for the page, and expanding it to read
  // the labels left 71 px. The phone gets a slim top bar, the site's row of tabs
  // over the foot of the screen, and behind its last tab an off-canvas drawer
  // (a Radix dialog, so focus is trapped and Escape closes it) with
  // every label visible. From `md` up it is the rail and the Tabs sidebar.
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
    <div className="h-dvh overflow-hidden flex flex-col md:flex-row bg-background">
      {/* ── Phone top bar, tabs and drawer (below md) ───────────────────── */}
      <div className="flex shrink-0 items-center gap-3 px-4 py-3 md:hidden">
        <BrandLogo small className="h-8 w-8" />
        <p className="mb-0 min-w-0 truncate text-lg font-semibold tracking-tight">ContentForge</p>
        <ThemeToggle className="ml-auto" />
      </div>
      <Dialog open={drawerOpen} onOpenChange={setDrawerOpen}>
        <PhoneTabs groups={groups} openGroup={visibleBlade} counts={counts}>
          <DialogTrigger asChild>
            <button type="button" className="site-nav-item" aria-label="Open menu">
              <span className="site-nav-mark">
                <Menu aria-hidden="true" />
              </span>
              Menu
            </button>
          </DialogTrigger>
        </PhoneTabs>
        <DialogContent
          aria-label="ContentForge menu"
          className="left-0 top-0 h-dvh w-72 max-w-[85vw] translate-x-0 translate-y-0 rounded-none border-0 p-0 gap-0 flex flex-col data-[state=open]:slide-in-from-left data-[state=closed]:slide-out-to-left data-[state=open]:zoom-in-100 data-[state=closed]:zoom-out-100 sm:rounded-none"
        >
          <div className="min-h-14 shrink-0 px-4 pt-4 pb-3">
            <DialogTitle className="text-lg font-semibold leading-6 tracking-tight">
              ContentForge
            </DialogTitle>
            <DialogDescription className="text-xs leading-4 text-muted-foreground">
              Influencer CMS
            </DialogDescription>
            {role && (
              <p className="mb-0 text-xs leading-4 text-muted-foreground">
                Your role: {roleLabel(role)}
              </p>
            )}
          </div>
          <nav
            className="flex-1 min-h-0 overflow-y-auto py-3 px-2 space-y-4"
            aria-label="ContentForge menu"
          >
            <NavGroups groups={groups} counts={counts} onNavigate={closeDrawer} />
          </nav>
          <DrawerFooter onSignOut={handleSignOut} onNavigate={closeDrawer} />
        </DialogContent>
      </Dialog>

      {/* ── Rail and Tabs sidebar (md and up) ───────────────────────────── */}
      <AdminRail
        groups={groups}
        counts={counts}
        state={rail}
        onSelectBlade={selectBlade}
        onBack={railBack}
        onPageChosen={pageChosen}
        focus={focus}
        onSignOut={handleSignOut}
      />
      {showTabs && <TabSidebar page={page} selectRef={selectRef} onBack={closeTabs} />}

      {/* ── Top bar and main content ─────────────────────────────────────── */}
      {/* `max-w-6xl`: on a 1440 px screen the rail and the Tabs sidebar leave
          about 1150 px, and a 1152 px column fills it without dead space
          either side. A page that is prose narrows itself. Side padding
          steps down on phones. */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <TopBar blade={visibleBlade} page={page} onPageChosen={pageChosen} role={role} />
        <div
          id="admin-main"
          className="relative min-h-0 flex-1 scroll-pb-24 overflow-y-auto md:scroll-pb-0"
        >
          <div className="mx-auto max-w-6xl p-4 pb-24 md:p-6">
            <CommandPalette />
            <SidebarTabsContext.Provider value={sidebarTabs}>
              <Outlet />
            </SidebarTabsContext.Provider>
          </div>
        </div>
      </div>
      <Toaster />
      <CalendarAlertsGate />
    </div>
  );
}

/**
 * The admin shell, with every card inside it drawn at the admin's size: a
 * 12px corner and 16px padding (docs/standards/admin-design-system.md,
 * "Spacing and cards"). The sizes are in components/ui/card.jsx. The public
 * site never renders this, so its cards keep their own size (#2054).
 */
export default function AdminLayout() {
  return (
    <CardSize size="admin">
      <AdminShell />
    </CardSize>
  );
}
