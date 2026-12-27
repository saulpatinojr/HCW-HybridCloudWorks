/**
 * The menu is the navigation registry (config/adminNav.js, ADR 0033 §3):
 * the groups (Blades) a first-time user can read, the order the work happens
 * in, and one sentence per item shown on hover. These tests pin the decisions the
 * owner made on 2026-10-03, so the next edit to the array is a visible one.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation, useSearchParams } from 'react-router';

vi.mock('@/lib/api', () => ({
  postJSON: vi.fn(),
}));

import { postJSON } from '@/lib/api';
import { AdminRoleProvider } from '@/hooks/useAdminRole';
import { ThemeProvider } from '@/context/ThemeContext';
import { visibleNavFor } from '@/config/adminNav';
import { tabsForPage } from '@/config/adminTabs';
import HubTabs from '@/components/admin/HubTabs';
import { Card, CardContent } from '@/components/ui/card';
import AdminLayout, { NAV_GROUPS } from './AdminLayout';

const group = (label) => NAV_GROUPS.find((g) => g.label === label);

describe('the navigation registry', () => {
  it('has the seven groups, in the order the owner chose', () => {
    expect(NAV_GROUPS.map((g) => g.label)).toEqual([
      'Home',
      'Pipeline',
      'Enhanced',
      'Creative',
      'Amplify',
      'Spotlight',
      'Platform',
    ]);
  });

  it('runs the Pipeline in the order the work happens, ending at Live Pages', () => {
    expect(group('Pipeline').items.map((i) => i.label)).toEqual([
      'New Content',
      'Drafts',
      'Interviews',
      'Review Queue',
      'Editor',
      'Publish',
      'Live Pages',
    ]);
  });

  it('replaces the generic Content group with Enhanced, holding Listen & Learn and Labs', () => {
    expect(group('Content')).toBeUndefined();
    const labels = group('Enhanced').items.map((i) => i.label);
    expect(labels).toContain('Listen & Learn');
    expect(labels).toContain('Labs');
    expect(labels).toContain('Frameworks');
    expect(labels).toContain('Coder Corner');
  });

  it('keeps Labs and Listen & Learn out of Platform and Spotlight', () => {
    expect(group('Platform').items.map((i) => i.label)).toEqual([
      'Platform Settings',
      'Health',
      'Integrations',
      // #1905: the agent keys and the Cloudflare zone, beside Integrations.
      // #1951: no Page is named for a vendor, so the zone's Page is
      // Networking and Google's figures are Search Insights.
      'Agents',
      'Networking',
      'Cost',
      'Search Insights',
    ]);
    expect(group('Spotlight').items.map((i) => i.label)).toEqual([
      'Speaking',
      // #2161: the talks themselves, beside the events.
      'Session Catalog',
      // #2228: events the owner means to attend, beside the talks.
      'Events',
      'Certifications',
      'Ambassador',
      'Doc Vault',
    ]);
  });

  it('names the two image pages so their relationship is in the names', () => {
    const labels = group('Creative').items.map((i) => i.label);
    expect(labels).toContain('Image Prompts');
    expect(labels).toContain('Image Gallery');
    expect(labels).not.toContain('Prompts');
  });

  it('gives every group and every item a one-sentence description', () => {
    for (const g of NAV_GROUPS) {
      expect(g.description.length, g.label).toBeGreaterThan(20);
      for (const item of g.items) {
        expect(item.description.length, item.label).toBeGreaterThan(20);
        expect(item.to, item.label).toMatch(/^\/admin/);
        expect(item.icon, item.label).toBeTypeOf('object');
      }
    }
  });

  it('declares no text tag on any menu item (#566)', () => {
    for (const item of NAV_GROUPS.flatMap((g) => g.items)) {
      expect(item, item.label).not.toHaveProperty('pill');
    }
  });

  it('labels the newsletter page Newsletter Hub', () => {
    const items = NAV_GROUPS.flatMap((g) => g.items);
    const hub = items.find((item) => item.label === 'Newsletter Hub');
    expect(hub.to).toBe('/admin/newsletter-hub');
    expect(items.map((item) => item.label)).not.toContain('Mailing List');
  });

  it('no longer offers the routes that were merged away', () => {
    const everyRoute = NAV_GROUPS.flatMap((g) => g.items.map((i) => i.to));
    for (const retired of [
      '/admin/ops-health',
      '/admin/diagnostics',
      '/admin/connections',
      '/admin/api-keys',
    ]) {
      expect(everyRoute).not.toContain(retired);
    }
    expect(new Set(everyRoute).size).toBe(everyRoute.length);
  });
});

/**
 * The rendered shell: a rail that drills down from Blades to Pages, a second
 * sidebar with the open Page's Tabs, and a top bar. The live badges, the one
 * main landmark and the descriptions on hover are as before (#566).
 */
describe('the admin rail', () => {
  beforeEach(() => {
    postJSON.mockResolvedValue({
      stats: {
        blog: { needsReview: 2, inProgress: 1, published: 5 },
        news: { needsReview: 1 },
        framework: { inProgress: 3, published: 2 },
      },
    });
  });

  afterEach(() => {
    document.documentElement.classList.remove('dark');
  });

  /** The address, printed, so a test can read where a click led. */
  function Address() {
    const { pathname, search } = useLocation();
    return <p data-testid="address">{`${pathname}${search}`}</p>;
  }

  /**
   * A Labs page with the real Labs tabs and the tab handler most Pages have:
   * choosing a tab replaces the whole query string with `?tab=<id>`.
   */
  function LabsWithTabs() {
    const [params, setParams] = useSearchParams();
    const tabs = tabsForPage('labs');
    const active = tabs.find((tab) => tab.id === params.get('tab'))?.id ?? tabs[0].id;
    return (
      <>
        <h1>Labs page</h1>
        <HubTabs
          tabs={tabs}
          active={active}
          onSelect={(id) => setParams({ tab: id })}
          idPrefix="labs"
          label="Labs"
        >
          <p>panel of {active}</p>
        </HubTabs>
      </>
    );
  }

  /**
   * The role is what AdminAuthGuard provides in the app (AP-F4); the whole
   * menu is the owner's view, so these tests see it as a super_admin.
   */
  function renderAdmin(path = '/admin/labs', role = 'super_admin') {
    return render(
      <AdminRoleProvider value={role}>
        <ThemeProvider>
          <main id="main-content" tabIndex={-1}>
            <MemoryRouter initialEntries={[path]}>
              <Routes>
                <Route path="/admin" element={<AdminLayout />}>
                  <Route index element={<h1>Dashboard page</h1>} />
                  <Route path="labs" element={<LabsWithTabs />} />
                  <Route path="health" element={<h1>Health page</h1>} />
                  <Route path="drafts" element={<h1>Drafts page</h1>} />
                  <Route path="review-queue" element={<h1>Queue page</h1>} />
                </Route>
              </Routes>
              <Address />
            </MemoryRouter>
          </main>
        </ThemeProvider>
      </AdminRoleProvider>
    );
  }

  const rail = () => screen.getByRole('navigation', { name: 'ContentForge' });
  const inRail = () => within(rail());
  const railHrefs = () =>
    inRail()
      .getAllByRole('link')
      .map((link) => link.getAttribute('href'));

  describe('drill-down', () => {
    it('shows every Blade on the Dashboard, and no Page of any Blade', () => {
      renderAdmin('/admin');
      expect(rail()).toHaveAttribute('data-rail-view', 'blades');
      for (const blade of ['Pipeline', 'Enhanced', 'Creative', 'Amplify', 'Spotlight']) {
        expect(inRail().getByRole('button', { name: new RegExp(`^${blade}`) })).toBeInTheDocument();
      }
      expect(inRail().getByRole('button', { name: 'Platform' })).toBeInTheDocument();
      // Home has one Page, so it is that Page's link rather than a drill-down.
      expect(inRail().getByRole('link', { name: 'Home' })).toHaveAttribute('href', '/admin');
      expect(railHrefs()).toEqual(['/admin']);
      expect(inRail().queryByRole('button', { name: 'Back' })).not.toBeInTheDocument();
    });

    it('pins a chosen Blade at the top and lists its Pages beneath it, in registry order', () => {
      const { container } = renderAdmin('/admin');
      fireEvent.click(inRail().getByRole('button', { name: /^Pipeline/ }));

      expect(rail()).toHaveAttribute('data-rail-view', 'pages');
      expect(container.querySelector('[data-pinned-blade]')).toHaveAttribute(
        'data-pinned-blade',
        'pipeline'
      );
      expect(railHrefs()).toEqual(group('Pipeline').items.map((item) => item.to));
      // The other Blades are gone from the rail until Back.
      expect(inRail().queryByRole('button', { name: /^Enhanced/ })).not.toBeInTheDocument();
      // Choosing a Blade is not a navigation: the Page on screen stays.
      expect(screen.getByText('Dashboard page')).toBeInTheDocument();
    });

    it('opens on the Blade of the Page in the address', () => {
      const { container } = renderAdmin('/admin/labs');
      expect(container.querySelector('[data-pinned-blade]')).toHaveAttribute(
        'data-pinned-blade',
        'enhanced'
      );
      expect(inRail().getByRole('link', { name: 'Labs' })).toHaveAttribute('aria-current', 'page');
    });

    it('goes back from a Page with Tabs in two steps: the Tabs close, then every Blade returns', () => {
      renderAdmin('/admin/labs');
      expect(screen.getByRole('complementary', { name: 'Labs tabs' })).toBeInTheDocument();

      fireEvent.click(inRail().getByRole('button', { name: 'Back' }));
      expect(screen.queryByRole('complementary', { name: 'Labs tabs' })).not.toBeInTheDocument();
      expect(rail()).toHaveAttribute('data-rail-view', 'pages');

      fireEvent.click(inRail().getByRole('button', { name: 'Back' }));
      expect(rail()).toHaveAttribute('data-rail-view', 'blades');
      expect(inRail().getByRole('button', { name: /^Pipeline/ })).toBeInTheDocument();
      // Back is not a navigation either.
      expect(screen.getByText('Labs page')).toBeInTheDocument();
    });

    it('goes back from a Page without Tabs in one step', () => {
      renderAdmin('/admin/drafts');
      expect(screen.queryByRole('navigation', { name: 'Tabs' })).not.toBeInTheDocument();
      fireEvent.click(inRail().getByRole('button', { name: 'Back' }));
      expect(rail()).toHaveAttribute('data-rail-view', 'blades');
    });

    it('follows a Page link: the Page opens and its Blade stays pinned', async () => {
      const { container } = renderAdmin('/admin');
      fireEvent.click(inRail().getByRole('button', { name: /^Pipeline/ }));
      fireEvent.click(inRail().getByRole('link', { name: 'Drafts' }));
      expect(await screen.findByText('Drafts page')).toBeInTheDocument();
      expect(container.querySelector('[data-pinned-blade]')).toHaveAttribute(
        'data-pinned-blade',
        'pipeline'
      );
    });
  });

  describe('the Tabs sidebar', () => {
    const tabsNav = () => within(screen.getByRole('navigation', { name: 'Tabs' }));
    const address = () => screen.getByTestId('address').textContent;

    it('lists the open Page’s tabs as buttons, with the current one marked', () => {
      renderAdmin('/admin/labs?job=one');
      const buttons = tabsNav().getAllByRole('button');
      expect(buttons.map((button) => button.textContent)).toEqual(
        tabsForPage('labs').map((tab) => tab.label)
      );
      // Buttons, like the Page's own tab bar: the shell writes no address of
      // its own, so it cannot get a Page's rule for its address wrong.
      expect(tabsNav().queryAllByRole('link')).toHaveLength(0);
      // No `?tab=` yet, so the Page's default tab is the current one.
      expect(
        buttons.filter((button) => button.getAttribute('aria-current') === 'page')
      ).toHaveLength(1);
      expect(buttons[0]).toHaveAttribute('aria-current', 'page');
    });

    it('changes the tab through the Page’s own handler, so the address is the one the tab bar gives', () => {
      // The Page's handler drops `?job=`; an address built by the shell would
      // not know to. Both must land on the same address.
      renderAdmin('/admin/labs?job=one');
      const [, second] = tabsForPage('labs');
      fireEvent.click(tabsNav().getByRole('button', { name: second.label }));
      expect(address()).toBe(`/admin/labs?tab=${second.id}`);
      expect(screen.getByText(`panel of ${second.id}`)).toBeInTheDocument();
      expect(tabsNav().getByRole('button', { name: second.label })).toHaveAttribute(
        'aria-current',
        'page'
      );
    });

    it('falls back to the plain `?tab=` address for a Page whose tab bar has registered nothing', () => {
      // Health here is a bare heading with no tab bar, so nothing registers.
      renderAdmin('/admin/health');
      const [, second] = tabsForPage('health');
      fireEvent.click(tabsNav().getByRole('button', { name: second.label }));
      expect(address()).toBe(`/admin/health?tab=${second.id}`);
    });

    it('hides the Page’s own tab bar beside it, and gives it back when the sidebar closes', () => {
      renderAdmin('/admin/labs');
      expect(screen.getByRole('tablist').className).toMatch(/(^|\s)md:hidden(\s|$)/);
      const sidebar = screen.getByRole('complementary', { name: 'Labs tabs' });
      fireEvent.click(within(sidebar).getByRole('button', { name: 'Back' }));
      expect(screen.queryByRole('complementary', { name: 'Labs tabs' })).not.toBeInTheDocument();
      expect(screen.getByRole('tablist').className).not.toContain('md:hidden');
    });

    it('stays closed when that link is Ctrl-clicked, which opens a new browser tab instead', () => {
      renderAdmin('/admin/labs');
      fireEvent.click(inRail().getByRole('button', { name: 'Back' }));
      fireEvent.click(inRail().getByRole('link', { name: 'Labs' }), { ctrlKey: true });
      expect(screen.queryByRole('navigation', { name: 'Tabs' })).not.toBeInTheDocument();
    });

    it('comes back when the link of the Page on screen is chosen again', () => {
      renderAdmin('/admin/labs');
      fireEvent.click(inRail().getByRole('button', { name: 'Back' }));
      expect(screen.queryByRole('navigation', { name: 'Tabs' })).not.toBeInTheDocument();
      fireEvent.click(inRail().getByRole('link', { name: 'Labs' }));
      expect(screen.getByRole('navigation', { name: 'Tabs' })).toBeInTheDocument();
    });
  });

  describe('keyboard focus across a drill step (WCAG 2.4.3)', () => {
    it('moves to Back when a Blade is chosen, since the Blade’s button is gone', () => {
      renderAdmin('/admin');
      fireEvent.click(inRail().getByRole('button', { name: /^Pipeline/ }));
      expect(inRail().getByRole('button', { name: 'Back' })).toHaveFocus();
    });

    it('returns to the Blade just left when Back goes to every Blade', () => {
      renderAdmin('/admin/drafts');
      fireEvent.click(inRail().getByRole('button', { name: 'Back' }));
      expect(inRail().getByRole('button', { name: /^Pipeline/ })).toHaveFocus();
    });

    it('stays on Back while Back only closes the Tabs', () => {
      renderAdmin('/admin/labs');
      const back = inRail().getByRole('button', { name: 'Back' });
      back.focus();
      fireEvent.click(back);
      expect(screen.queryByRole('navigation', { name: 'Tabs' })).not.toBeInTheDocument();
      expect(inRail().getByRole('button', { name: 'Back' })).toHaveFocus();
    });

    it('moves to the rail’s Back when the Tabs sidebar’s own Back closes it', () => {
      renderAdmin('/admin/labs');
      const sidebar = screen.getByRole('complementary', { name: 'Labs tabs' });
      fireEvent.click(within(sidebar).getByRole('button', { name: 'Back' }));
      expect(inRail().getByRole('button', { name: 'Back' })).toHaveFocus();
    });

    it('moves to the Blade’s link where the rail has no Back to give', () => {
      // A viewer's Platform is Health alone: no drill-down, so no Back.
      renderAdmin('/admin/health', 'viewer');
      const sidebar = screen.getByRole('complementary', { name: 'Health tabs' });
      fireEvent.click(within(sidebar).getByRole('button', { name: 'Back' }));
      // It closes, even though the rail is showing every Blade and has no Back.
      expect(screen.queryByRole('complementary', { name: 'Health tabs' })).not.toBeInTheDocument();
      expect(inRail().getByRole('link', { name: 'Platform' })).toHaveFocus();
      // And the Blade's link, which is that Page's link, brings the Tabs back.
      fireEvent.click(inRail().getByRole('link', { name: 'Platform' }));
      expect(screen.getByRole('complementary', { name: 'Health tabs' })).toBeInTheDocument();
    });
  });

  it('renders none of the retired tags', async () => {
    renderAdmin('/admin/review-queue');
    await inRail().findByText('3');
    for (const tag of ['New', 'Podcast', 'Publer', 'Linkie', 'Resend', 'VPS']) {
      expect(inRail().queryByText(tag)).not.toBeInTheDocument();
    }
  });

  it('keeps the live count badges for the review queue, the editor and live pages', async () => {
    renderAdmin('/admin/review-queue');
    // queue = 2 + 1 needing review; editor = 1 + 3 in progress; live = 5 + 2.
    const queue = await inRail().findByRole('link', { name: /^Review Queue/ });
    const editor = inRail().getByRole('link', { name: /^Editor/ });
    const live = inRail().getByRole('link', { name: /^Live Pages/ });
    expect(await within(queue).findByText('3')).toBeInTheDocument();
    expect(within(editor).getByText('4')).toBeInTheDocument();
    expect(within(live).getByText('7')).toBeInTheDocument();
  });

  it('folds the live count into the link name, so a screen reader hears it and the badge is decoration (AP-F2)', async () => {
    renderAdmin('/admin/review-queue');
    const queue = await inRail().findByRole('link', { name: 'Review Queue, 3 waiting' });
    expect(within(queue).getByText('3')).toHaveAttribute('aria-hidden', 'true');
    expect(inRail().getByRole('link', { name: 'Drafts' })).toBeInTheDocument();
  });

  it('carries the total of a Blade’s Pages on the Blade, in its name', async () => {
    renderAdmin('/admin');
    // queue 3 + editor 4 + live 7; Publish has no ready count in this snapshot.
    const pipeline = await inRail().findByRole('button', { name: 'Pipeline, 14 waiting' });
    expect(within(pipeline).getByText('14')).toHaveAttribute('aria-hidden', 'true');
    expect(inRail().getByRole('button', { name: 'Platform' })).toBeInTheDocument();
  });

  it('labels every control in text, so nothing depends on hover', () => {
    renderAdmin('/admin/labs');
    for (const link of inRail().getAllByRole('link')) {
      expect(link.textContent.trim().length, link.getAttribute('href')).toBeGreaterThan(0);
      // The visible label is where the accessible name starts (WCAG 2.5.3).
      expect(link).toHaveAccessibleName(new RegExp(`^${link.textContent.trim()}`));
    }
    expect(within(inRail().getByRole('button', { name: 'Back' })).getByText('Back')).toBeVisible();
  });

  it('explains every Blade and Page on hover with the registry sentence', () => {
    renderAdmin('/admin/review-queue');
    const queue = inRail().getByRole('link', { name: /^Review Queue/ });
    expect(queue).toHaveAttribute('title', group('Pipeline').items[3].description);
    fireEvent.click(inRail().getByRole('button', { name: 'Back' }));
    expect(inRail().getByRole('button', { name: /^Enhanced/ })).toHaveAttribute(
      'title',
      group('Enhanced').description
    );
  });

  it('pins the rail and scrolls the content column instead of the window', () => {
    const { container } = renderAdmin();
    const aside = container.querySelector('aside');
    expect(aside.className).toMatch(/(^|\s)sticky(\s|$)/);
    expect(aside.className).toMatch(/(^|\s)top-0(\s|$)/);
    expect(aside.className).toMatch(/(^|\s)h-dvh(\s|$)/);
    expect(rail().className).toContain('overflow-y-auto');
    const shell = aside.parentElement;
    expect(shell.className).toMatch(/(^|\s)h-dvh(\s|$)/);
    expect(shell.className).toContain('overflow-hidden');
    const content = container.querySelector('#admin-main');
    expect(content.className).toContain('overflow-y-auto');
    expect(within(content).getByText('Labs page')).toBeInTheDocument();
    // The top bar is outside the scrolling column, so it never scrolls away.
    const topBar = container.querySelector('[data-admin-topbar]');
    expect(content.contains(topBar)).toBe(false);
  });

  it('leaves exactly one main landmark on an admin route', () => {
    renderAdmin();
    const mains = screen.getAllByRole('main');
    expect(mains).toHaveLength(1);
    expect(mains[0]).toHaveAttribute('id', 'main-content');
  });

  it('sets a document title for every admin route from the registry (AP-F3)', () => {
    document.title = 'HybridCloudWorks';
    renderAdmin('/admin/labs');
    expect(document.title).toBe('Labs · ContentForge');
  });

  describe('the top bar', () => {
    const topBar = (container) => within(container.querySelector('[data-admin-topbar]'));

    it('says where you are: the brand, the Blade and the Page', () => {
      const { container } = renderAdmin('/admin/labs');
      const bar = topBar(container);
      expect(bar.getByText('ContentForge')).toBeInTheDocument();
      expect(bar.getByText('Enhanced')).toBeInTheDocument();
      expect(bar.getByText('Labs')).toBeInTheDocument();
    });

    it('makes every step of the path a link: the Dashboard, the Blade’s first Page, the Page', () => {
      const { container } = renderAdmin('/admin/labs?tab=runs');
      const path = topBar(container).getByRole('navigation', { name: 'Breadcrumb' });
      const links = within(path).getAllByRole('link');
      const enhanced = NAV_GROUPS.find((g) => g.label === 'Enhanced');
      expect(links.map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
        ['ContentForge', '/admin'],
        ['Enhanced', enhanced.items[0].to],
        ['Labs', '/admin/labs'],
      ]);
      expect(links[2]).toHaveAttribute('aria-current', 'page');
      fireEvent.click(links[2]);
      expect(screen.getByTestId('address')).toHaveTextContent(/^\/admin\/labs$/);
      fireEvent.click(links[0]);
      expect(screen.getByText('Dashboard page')).toBeInTheDocument();
    });

    it('points the Blade at the first Page the role can open', () => {
      const { container } = renderAdmin('/admin/health', 'viewer');
      const links = topBar(container).getAllByRole('link');
      expect(links.map((link) => link.getAttribute('href'))).toEqual([
        '/admin',
        '/admin/health',
        '/admin/health',
      ]);
    });

    it('switches between the light and the dark theme, and names what the button will do', () => {
      const { container } = renderAdmin('/admin/labs');
      const html = document.documentElement;
      const before = html.classList.contains('dark');
      const bar = topBar(container);
      fireEvent.click(
        bar.getByRole('button', { name: before ? 'Use light theme' : 'Use dark theme' })
      );
      expect(html.classList.contains('dark')).toBe(!before);
      expect(
        bar.getByRole('button', { name: before ? 'Use dark theme' : 'Use light theme' })
      ).toBeInTheDocument();
    });
  });

  it('marks the page for the neutral admin palette while the shell is on screen, and not after', () => {
    const { unmount } = renderAdmin();
    expect(document.documentElement).toHaveAttribute('data-admin');
    unmount();
    expect(document.documentElement).not.toHaveAttribute('data-admin');
  });

  // The shared card has 16px padding inside the shell and its public size
  // everywhere else (#2054); the 12px corner is the same in both. The sizes are in
  // components/ui/card.jsx; the shell is the one place that asks for the
  // admin's.
  it('draws the shared card at the admin size on a Page, and at the site size outside the shell', () => {
    const PageCard = () => (
      <Card data-testid="page-card">
        <CardContent data-testid="page-card-body">A card</CardContent>
      </Card>
    );
    const { unmount } = render(
      <AdminRoleProvider value="super_admin">
        <ThemeProvider>
          <MemoryRouter initialEntries={['/admin/health']}>
            <Routes>
              <Route path="/admin" element={<AdminLayout />}>
                <Route path="health" element={<PageCard />} />
              </Route>
            </Routes>
          </MemoryRouter>
        </ThemeProvider>
      </AdminRoleProvider>
    );
    expect(screen.getByTestId('page-card')).toHaveClass('rounded-xl');
    expect(screen.getByTestId('page-card-body').className).toBe('p-4 pt-0');
    unmount();

    render(<PageCard />);
    expect(screen.getByTestId('page-card')).toHaveClass('rounded-xl');
    expect(screen.getByTestId('page-card-body').className).toBe('p-6 pt-0');
  });

  /**
   * Role gating (AP-F4, #928): the rail is the registry cut to the role the
   * guard verified, and the role is printed in the top bar. The server still
   * refuses on its own; this is the viewer not learning that from a 403.
   */
  describe('cut to the signed-in role (AP-F4)', () => {
    /** Every Page link the rail offers this role, Blade by Blade. */
    function everyRailHref() {
      const hrefs = new Set(railHrefs());
      // A role with one Page per Blade has no Blade to drill into, so no buttons.
      const blades = inRail()
        .queryAllByRole('button')
        .map((button) => button.getAttribute('aria-label'));
      for (const name of blades) {
        fireEvent.click(inRail().getByRole('button', { name }));
        for (const href of railHrefs()) hrefs.add(href);
        fireEvent.click(inRail().getByRole('button', { name: 'Back' }));
      }
      return [...hrefs];
    }

    it('shows a viewer the Dashboard and Health, and no Blade it has nothing in', () => {
      const { container } = renderAdmin('/admin', 'viewer');
      expect(inRail().getByRole('link', { name: 'Home' })).toHaveAttribute('href', '/admin');
      // Platform is down to one Page for a viewer, so it is that Page's link.
      expect(inRail().getByRole('link', { name: 'Platform' })).toHaveAttribute(
        'href',
        '/admin/health'
      );
      for (const blade of ['Pipeline', 'Enhanced', 'Creative', 'Amplify', 'Spotlight']) {
        expect(inRail().queryByText(blade)).not.toBeInTheDocument();
      }
      expect(everyRailHref()).toEqual(['/admin', '/admin/health']);
      expect(
        within(container.querySelector('[data-admin-topbar]')).getByText('Your role: Viewer')
      ).toBeInTheDocument();
    });

    it('shows a publisher every Page but the owner-only ones', () => {
      const { container } = renderAdmin('/admin', 'publisher');
      const expected = NAV_GROUPS.flatMap((g) => g.items)
        .filter((i) => !i.requiresBrain && i.minRole !== 'super_admin')
        .map((i) => i.to);
      expect(everyRailHref().sort()).toEqual(expected.sort());
      expect(
        within(container.querySelector('[data-admin-topbar]')).getByText('Your role: Publisher')
      ).toBeInTheDocument();
    });

    it('shows an editor everything but Publish, the Doc Vault, the Session Catalog and Events', () => {
      renderAdmin('/admin', 'editor');
      const hrefs = everyRailHref();
      expect(hrefs).not.toContain('/admin/publish');
      expect(hrefs).not.toContain('/admin/doc-vault');
      expect(hrefs).not.toContain('/admin/session-catalog');
      expect(hrefs).not.toContain('/admin/events');
      expect(hrefs).toContain('/admin/integrations');
      expect(hrefs).toContain('/admin/review-queue');
      expect(hrefs).toHaveLength(
        NAV_GROUPS.flatMap((g) => g.items).filter((i) => !i.requiresBrain).length - 4
      );
    });

    it('shows the viewer menu, and no role line, when no role has been provided', () => {
      const { container } = renderAdmin('/admin', null);
      expect(everyRailHref()).toEqual(['/admin', '/admin/health']);
      expect(
        within(container.querySelector('[data-admin-topbar]')).queryByText(/Your role/)
      ).toBeNull();
    });

    it('offers nothing of a Page the role cannot open: no rail link, no Tabs, no name in the top bar', () => {
      const { container } = renderAdmin('/admin/labs', 'viewer');
      expect(rail()).toHaveAttribute('data-rail-view', 'blades');
      expect(railHrefs()).toEqual(['/admin', '/admin/health']);
      expect(screen.queryByRole('navigation', { name: 'Tabs' })).not.toBeInTheDocument();
      const bar = within(container.querySelector('[data-admin-topbar]'));
      expect(bar.queryByText('Labs')).not.toBeInTheDocument();
      expect(bar.queryByText('Enhanced')).not.toBeInTheDocument();
      // The Page's own tab bar is not hidden for a sidebar that is not there.
      expect(screen.getByRole('tablist').className).not.toContain('md:hidden');
    });

    it('treats a Blade with one Page the same on that Page: every Blade, no Back, its Tabs open', () => {
      renderAdmin('/admin/health', 'viewer');
      expect(rail()).toHaveAttribute('data-rail-view', 'blades');
      expect(inRail().queryByRole('button', { name: 'Back' })).not.toBeInTheDocument();
      expect(inRail().getByRole('link', { name: 'Platform' })).toHaveAttribute(
        'aria-current',
        'page'
      );
      expect(screen.getByRole('navigation', { name: 'Tabs' })).toBeInTheDocument();
    });
  });
});

/**
 * The phone shell (estate review 2026-10-06, AP-F1): below `md` the rail is
 * not rendered; a top bar carries a menu button that opens a drawer with every
 * label visible, and the drawer closes on navigation.
 */
describe('the phone drawer', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} });
    postJSON.mockResolvedValue({ stats: { blog: { needsReview: 2 } } });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  /** The shell at /admin/labs with a second route, so a drawer link has a page to land on and close over. */
  function renderShell(role = 'super_admin') {
    return render(
      <AdminRoleProvider value={role}>
        <main id="main-content" tabIndex={-1}>
          <MemoryRouter initialEntries={['/admin/labs']}>
            <Routes>
              <Route path="/admin" element={<AdminLayout />}>
                <Route path="labs" element={<h1>Labs page</h1>} />
                <Route path="review-queue" element={<h1>Queue page</h1>} />
              </Route>
            </Routes>
          </MemoryRouter>
        </main>
      </AdminRoleProvider>
    );
  }

  it('hides the rail below md and offers tabs with a menu button in place of it', () => {
    const { container } = renderShell();
    const aside = container.querySelector('aside');
    expect(aside.className).toMatch(/(^|\s)hidden(\s|$)/);
    expect(aside.className).toMatch(/(^|\s)md:flex(\s|$)/);
    const bar = screen.getByRole('button', { name: 'Open menu' }).closest('nav');
    expect(bar.className).toMatch(/(^|\s)md:hidden(\s|$)/);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('opens each of the first Blades from its tab, and marks the one you are in', () => {
    renderShell();
    const tabs = within(screen.getByRole('navigation', { name: 'ContentForge, main places' }));
    const links = tabs.getAllByRole('link');
    expect(links.map((link) => link.getAttribute('href'))).toEqual(
      visibleNavFor('super_admin', { brain: false })
        .slice(0, 4)
        .map((group) => group.items[0].to)
    );
    // /admin/labs is a Page of Enhanced.
    expect(links.filter((link) => link.hasAttribute('aria-current'))).toEqual([
      tabs.getByRole('link', { name: 'Enhanced' }),
    ]);
  });

  it('gives a role only the tabs it can open', () => {
    renderShell('viewer');
    const tabs = within(screen.getByRole('navigation', { name: 'ContentForge, main places' }));
    expect(tabs.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([
      '/admin',
      '/admin/health',
    ]);
  });

  it('opens a labelled drawer with every item readable, and closes it when an item is chosen', async () => {
    const { findByRole, getByRole, queryByRole } = screen;
    renderShell();
    getByRole('button', { name: 'Open menu' }).click();
    const drawer = await findByRole('dialog');
    const menu = within(drawer).getByRole('navigation', { name: 'ContentForge menu' });
    // Labels are text in the drawer, not tooltips: a phone has no hover.
    expect(within(menu).getByText('Review Queue')).toBeInTheDocument();
    expect(within(menu).getByText('Platform Settings')).toBeInTheDocument();
    expect(within(drawer).getByRole('button', { name: 'Sign Out' })).toBeInTheDocument();
    within(menu)
      .getByRole('link', { name: /Review Queue/ })
      .click();
    await screen.findByText('Queue page');
    await vi.waitFor(() => expect(queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('cuts the drawer to the role too, and prints the role in its header (AP-F4)', async () => {
    renderShell('viewer');
    screen.getByRole('button', { name: 'Open menu' }).click();
    const drawer = await screen.findByRole('dialog');
    expect(within(drawer).getByText('Your role: Viewer')).toBeInTheDocument();
    const menu = within(within(drawer).getByRole('navigation', { name: 'ContentForge menu' }));
    expect(menu.getByText('Health')).toBeInTheDocument();
    expect(menu.queryByText('Platform Settings')).not.toBeInTheDocument();
    expect(menu.queryByText('Review Queue')).not.toBeInTheDocument();
  });

  it('gives the content column phone padding and a desktop column that fills a 1440 px screen', () => {
    const { container } = renderShell();
    const column = container.querySelector('#admin-main > div');
    expect(column.className).toContain('max-w-6xl');
    expect(column.className).toMatch(/(^|\s)p-4(\s|$)/);
    expect(column.className).toMatch(/(^|\s)md:p-6(\s|$)/);
  });
});
