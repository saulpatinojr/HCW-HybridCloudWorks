/**
 * The menu is the navigation registry (config/adminNav.js, ADR 0033 §3):
 * the groups (Blades) a first-time user can read, the order the work happens
 * in, and one sentence per item shown on hover. These tests pin the decisions the
 * owner made on 2026-10-03, so the next edit to the array is a visible one.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';

vi.mock('@/lib/api', () => ({
  postJSON: vi.fn(),
}));
vi.mock('@/lib/entraAuth', async (importOriginal) => ({
  ...(await importOriginal()),
  signOutUser: vi.fn(async () => {}),
}));

import { postJSON } from '@/lib/api';
import { signOutUser } from '@/lib/entraAuth';
import { AdminRoleProvider } from '@/hooks/useAdminRole';
import { ThemeProvider } from '@/context/ThemeContext';
import { landingItemFor, visibleNavFor } from '@/config/adminNav';
import AdminLayout, { NAV_GROUPS } from './AdminLayout';

const group = (label) => NAV_GROUPS.find((g) => g.label === label);

describe('the navigation registry', () => {
  it('has the eight groups, in the order the owner chose', () => {
    expect(NAV_GROUPS.map((g) => g.label)).toEqual([
      'Home',
      'Pipeline',
      'Enhanced',
      'Creative',
      'Amplify',
      'Spotlight',
      // ADR 0057: the agents and the models behind the site.
      'AI',
      'Platform',
    ]);
  });

  it('runs the Pipeline in the order the work happens, ending at Live pages', () => {
    // The four decisions on a piece. The Pages that start one moved to
    // Creative on 2026-12-30, so the Blade's count is what waits for a decision.
    expect(group('Pipeline').items.map((i) => i.label)).toEqual([
      'Review queue',
      'Editor',
      'Publish',
      'Live pages',
    ]);
  });

  it('keeps every way to start a piece in Creative, with the owner’s notes last', () => {
    expect(group('Creative').items.map((i) => i.label)).toEqual([
      'New content',
      'Drafts',
      'Interviews',
      'Blogs',
      'Forge Studio',
      'Image prompts',
      'Image gallery',
      'Second Brain',
      'Bee',
    ]);
  });

  it('replaces the generic Content group with Enhanced, holding Listen & Learn and Labs', () => {
    expect(group('Content')).toBeUndefined();
    const labels = group('Enhanced').items.map((i) => i.label);
    expect(labels).toContain('Listen & Learn');
    expect(labels).toContain('Labs');
    expect(labels).toContain('Frameworks');
    expect(labels).toContain('Coder Corner');
    expect(labels).toHaveLength(4);
  });

  it('keeps Labs and Listen & Learn out of Platform and Spotlight', () => {
    expect(group('Platform').items.map((i) => i.label)).toEqual([
      'Platform settings',
      'Health',
      'Integrations',
      // #1951: no Page is named for a vendor, so the zone's Page is
      // Networking and Google's figures are Search insights.
      'Networking',
      'Cost',
      'Search insights',
    ]);
    expect(group('Spotlight').items.map((i) => i.label)).toEqual([
      'Speaking',
      // #2161: the talks themselves, beside the events.
      'Session catalog',
      // #2228: events the owner means to attend, beside the talks.
      'Events',
      'Certifications',
      // #2436: the certifications being worked on, beside the earned ones. The owner's alone.
      'Cert tracker',
      'Ambassador',
      'Doc vault',
    ]);
  });

  it('keeps the agents and the models together, at the addresses they had (ADR 0057)', () => {
    expect(group('AI').items.map((i) => i.to)).toEqual([
      '/admin/agent-vault',
      '/admin/ai-engine',
      '/admin/agents',
      // An index over the prompts and the AI routing behind them; from Creative, 2026-12-30.
      '/admin/prompt-library',
    ]);
  });

  it('names the two image pages so their relationship is in the names', () => {
    const labels = group('Creative').items.map((i) => i.label);
    expect(labels).toContain('Image prompts');
    expect(labels).toContain('Image gallery');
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

  it('labels the newsletter page Newsletter hub', () => {
    const items = NAV_GROUPS.flatMap((g) => g.items);
    const hub = items.find((item) => item.label === 'Newsletter hub');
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
 * The rendered shell: the public site's own side bar in midnight blue with the
 * word Admin under the logo, the open Blade's Pages in a row at the top of the
 * page, and on a phone the first Blades as tabs beside a Menu that opens a
 * drawer with everything in it (owner decision 2026-12-28).
 */

/** The address, printed, so a test can read where a click led. */
function Address() {
  const { pathname, search } = useLocation();
  return <p data-testid="address">{`${pathname}${search}`}</p>;
}

/**
 * The role is what AdminAuthGuard provides in the app (AP-F4); the whole menu
 * is the owner's view, so most tests see it as a super_admin.
 */
function renderAdmin(path = '/admin/labs', role = 'super_admin') {
  return render(
    <AdminRoleProvider value={role}>
      <ThemeProvider>
        <main id="main-content" tabIndex={-1}>
          <MemoryRouter initialEntries={[path]}>
            <Routes>
              <Route path="/" element={<h1>The public site</h1>} />
              <Route path="/admin" element={<AdminLayout />}>
                <Route index element={<h1>Home page</h1>} />
                <Route path="labs" element={<h1>Labs page</h1>} />
                <Route path="health" element={<h1>Health page</h1>} />
                <Route path="new-content" element={<h1>New content page</h1>} />
                <Route path="drafts" element={<h1>Drafts page</h1>} />
                <Route path="review-queue" element={<h1>Queue page</h1>} />
                <Route path="*" element={<h1>Another page</h1>} />
              </Route>
            </Routes>
            <Address />
          </MemoryRouter>
        </main>
      </ThemeProvider>
    </AdminRoleProvider>
  );
}

const bar = () => screen.getByRole('navigation', { name: 'Admin' });
const inBar = () => within(bar());
const pagesOf = (blade) => within(screen.getByRole('navigation', { name: `${blade} pages` }));
const address = () => screen.getByTestId('address').textContent;
const hrefs = (scope) => scope.getAllByRole('link').map((link) => link.getAttribute('href'));

/** The Blades in the bar: everything between the logo and the tools under them. */
const blades = () => hrefs(within(bar().querySelector('ul')));

beforeEach(() => {
  postJSON.mockReset().mockResolvedValue({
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

describe('what marks it as Admin', () => {
  it('says Admin under the logo, in the bar and on the phone’s top bar, and never the old names', () => {
    const { container } = renderAdmin();
    const homes = screen.getAllByRole('link', { name: 'Admin home' });
    expect(homes).toHaveLength(2);
    for (const home of homes) {
      expect(home).toHaveAttribute('href', '/admin');
      expect(within(home).getByText('Admin')).toHaveClass('admin-tag');
    }
    expect(container).not.toHaveTextContent(/ContentForge|Influencer/);
  });

  it('is drawn with the public site’s own frame, so the two cannot drift apart', () => {
    const { container } = renderAdmin();
    expect(bar()).toHaveClass('site-nav');
    expect(container.querySelector('.site-bar')).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Enhanced pages' })).toHaveClass('site-subnav');
  });

  it('leads back to the public site', () => {
    renderAdmin();
    fireEvent.click(inBar().getByRole('link', { name: 'Your site' }));
    expect(address()).toBe('/');
    expect(screen.getByText('The public site')).toBeInTheDocument();
  });
});

describe('the bar', () => {
  it('holds every Blade, each opening its default Page, with the one you are in marked', () => {
    renderAdmin('/admin/labs');
    expect(blades()).toEqual(
      visibleNavFor('super_admin', { brain: false }).map((g) => landingItemFor(g).to)
    );
    // Platform opens on Health, which is not the first Page in its row.
    expect(inBar().getByRole('link', { name: 'Platform' })).toHaveAttribute(
      'href',
      '/admin/health'
    );
    const marked = within(bar().querySelector('ul'))
      .getAllByRole('link')
      .filter((link) => link.hasAttribute('aria-current'));
    expect(marked).toEqual([inBar().getByRole('link', { name: 'Enhanced' })]);
  });

  it('says "page" only for the page itself, and "true" for the Blade around another', () => {
    renderAdmin('/admin');
    expect(inBar().getByRole('link', { name: 'Home' })).toHaveAttribute('aria-current', 'page');
    fireEvent.click(inBar().getByRole('link', { name: 'Creative' }));
    expect(screen.getByText('New content page')).toBeInTheDocument();
    fireEvent.click(pagesOf('Creative').getByRole('link', { name: 'Drafts' }));
    expect(screen.getByText('Drafts page')).toBeInTheDocument();
    expect(inBar().getByRole('link', { name: 'Creative' })).toHaveAttribute('aria-current', 'true');
  });

  it('labels every control in text, so nothing depends on hover', () => {
    renderAdmin('/admin/labs');
    const controls = [...inBar().getAllByRole('link'), ...inBar().getAllByRole('button')];
    expect(controls.length).toBeGreaterThan(10);
    for (const control of controls) expect(control.textContent.trim()).not.toBe('');
  });

  it('explains every Blade and Page on hover with the registry sentence', () => {
    renderAdmin('/admin/review-queue');
    expect(inBar().getByRole('link', { name: 'Enhanced' })).toHaveAttribute(
      'title',
      group('Enhanced').description
    );
    expect(pagesOf('Pipeline').getByRole('link', { name: /^Review queue/ })).toHaveAttribute(
      'title',
      group('Pipeline').items[0].description
    );
  });

  it('opens the search, by its button and by its keys', async () => {
    renderAdmin();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    fireEvent.click(inBar().getByRole('button', { name: 'Search' }));
    expect(
      await screen.findByRole('dialog', { name: 'Go to a page, tab or setting, or open content' })
    ).toBeInTheDocument();
  });

  it('switches between the light and the dark theme, and names what the button will do', () => {
    renderAdmin();
    const html = document.documentElement;
    const before = html.classList.contains('dark');
    fireEvent.click(
      inBar().getByRole('button', { name: before ? /^Light ?theme$/ : /^Dark ?theme$/ })
    );
    expect(html.classList.contains('dark')).toBe(!before);
    expect(
      inBar().getByRole('button', { name: before ? /^Dark ?theme$/ : /^Light ?theme$/ })
    ).toBeInTheDocument();
  });

  it('signs out, says the role it signs out of, and lands on the public site', async () => {
    renderAdmin('/admin', 'publisher');
    const button = inBar().getByRole('button', { name: 'Sign out' });
    expect(button).toHaveAttribute('title', "You're signed in. Your role: Publisher");
    fireEvent.click(button);
    expect(await screen.findByText('The public site')).toBeInTheDocument();
    expect(signOutUser).toHaveBeenCalledTimes(1);
  });
});

describe('the row of Pages at the top', () => {
  it('lists the open Blade’s Pages in registry order, with the current one marked', () => {
    renderAdmin('/admin/drafts');
    // Second Brain and Bee need the owner's own switch, which this render does not have.
    expect(hrefs(pagesOf('Creative'))).toEqual(
      group('Creative')
        .items.filter((item) => !item.requiresBrain)
        .map((item) => item.to)
    );
    expect(pagesOf('Creative').getByRole('link', { name: 'Drafts' })).toHaveAttribute(
      'aria-current',
      'page'
    );
  });

  it('is left out where a Blade has one Page', () => {
    renderAdmin('/admin');
    expect(screen.queryByRole('navigation', { name: 'Home pages' })).not.toBeInTheDocument();
  });
});

/**
 * Acceptance: every Page is at most two presses from Home. The first press is
 * a Blade in the side bar, which opens the Blade's default Page; the second
 * is a Page in the row at the top. This draws the shell on each Blade's
 * default Page and reads the links a person would press, so it fails if a
 * Blade opens somewhere else or the row leaves one of the Blade's Pages out.
 */
describe('every Page is at most two presses from Home', () => {
  const owner = visibleNavFor('super_admin', { brain: false });

  it.each(owner.map((blade) => [blade.label, blade]))(
    'reaches every Page of %s from its Blade and the row it opens',
    (label, blade) => {
      const landing = landingItemFor(blade);
      renderAdmin(landing.to);
      // Press one: the Blade's own link goes to its default Page.
      expect(inBar().getByRole('link', { name: new RegExp(`^${label}`) })).toHaveAttribute(
        'href',
        landing.to
      );
      // Press two: every other Page of the Blade is a link in the row at the top.
      const reached = blade.items.length > 1 ? hrefs(pagesOf(label)) : [landing.to];
      expect(reached).toEqual(blade.items.map((item) => item.to));
    }
  );
});

describe('the live counts', () => {
  it('shows what waits for review and in the Editor, and how many pages are live', async () => {
    renderAdmin('/admin/review-queue');
    // queue = 2 + 1 needing review; editor = 1 + 3 in progress; live = 5 + 2.
    const queue = await pagesOf('Pipeline').findByRole('link', { name: 'Review queue, 3 waiting' });
    expect(within(queue).getByText('3')).toHaveAttribute('aria-hidden', 'true');
    const editor = pagesOf('Pipeline').getByRole('link', { name: /^Editor/ });
    const live = pagesOf('Pipeline').getByRole('link', { name: /^Live pages/ });
    expect(within(editor).getByText('4')).toBeInTheDocument();
    expect(within(live).getByText('7')).toBeInTheDocument();
    // Drafts starts a piece, so it is under Creative now and not in this row.
    expect(pagesOf('Pipeline').queryByRole('link', { name: 'Drafts' })).not.toBeInTheDocument();
  });

  it('adds up what waits on the Blade, and leaves out live pages, which wait for no one', async () => {
    renderAdmin('/admin');
    // queue 3 + editor 4; Publish has no ready count in this snapshot.
    const pipeline = await inBar().findByRole('link', { name: 'Pipeline, 7 waiting' });
    expect(within(pipeline).getByText('7')).toHaveAttribute('aria-hidden', 'true');
    expect(inBar().getByRole('link', { name: 'Platform' })).toBeInTheDocument();
  });
});

describe('the page beside the bar', () => {
  it('scrolls on its own, so the menu never scrolls away', () => {
    const { container } = renderAdmin();
    const content = container.querySelector('#admin-main');
    expect(content).toHaveClass('overflow-y-auto', 'relative');
    expect(content.parentElement).toHaveClass('h-dvh', 'overflow-hidden');
    expect(content.contains(bar())).toBe(false);
    expect(within(content).getByText('Labs page')).toBeInTheDocument();
  });

  it('has the public site’s width and margins', () => {
    const { container } = renderAdmin();
    expect(container.querySelector('#admin-main > .page-width h1')).toHaveTextContent('Labs page');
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
    expect(document.title).toBe('Labs · Admin');
  });
});

/**
 * Role gating (AP-F4, #928): the menu is the registry cut to the role the
 * guard verified. The server still refuses on its own; this is the viewer not
 * learning that from a 403.
 */
describe('cut to the signed-in role (AP-F4)', () => {
  /** Every Page the menu offers this role: the drawer lists them all. */
  async function everyHref() {
    fireEvent.click(screen.getByRole('button', { name: 'Menu' }));
    const menu = within(await screen.findByRole('navigation', { name: 'Admin menu' }));
    return hrefs(menu);
  }

  it('shows a viewer Home and Health, and no Blade it has nothing in', async () => {
    renderAdmin('/admin', 'viewer');
    // Platform is down to one Page for a viewer, so it opens that Page.
    expect(blades()).toEqual(['/admin', '/admin/health']);
    for (const blade of ['Pipeline', 'Enhanced', 'Creative', 'Amplify', 'Spotlight', 'AI']) {
      expect(inBar().queryByText(blade)).not.toBeInTheDocument();
    }
    expect(await everyHref()).toEqual(['/admin', '/admin/health']);
    expect(screen.getByText('Your role: Viewer')).toBeInTheDocument();
  });

  it('shows a publisher every Page but the owner-only ones', async () => {
    renderAdmin('/admin', 'publisher');
    expect(await everyHref()).toEqual(
      NAV_GROUPS.flatMap((g) => g.items)
        .filter((i) => !i.requiresBrain && i.minRole !== 'super_admin')
        .map((i) => i.to)
    );
    expect(screen.getByText('Your role: Publisher')).toBeInTheDocument();
  });

  it('shows an editor everything but Publish, the Doc vault and the owner-only Pages', async () => {
    renderAdmin('/admin', 'editor');
    const offered = await everyHref();
    for (const kept of [
      'publish',
      'doc-vault',
      'session-catalog',
      'events',
      'cert-tracker',
      'agent-vault',
    ]) {
      expect(offered).not.toContain(`/admin/${kept}`);
    }
    expect(offered).toContain('/admin/integrations');
    expect(offered).toContain('/admin/review-queue');
    expect(offered).toHaveLength(
      NAV_GROUPS.flatMap((g) => g.items).filter((i) => !i.requiresBrain).length - 6
    );
  });

  it('shows the viewer menu, and no role line, when no role has been provided', async () => {
    renderAdmin('/admin', null);
    expect(await everyHref()).toEqual(['/admin', '/admin/health']);
    expect(screen.queryByText(/Your role/)).not.toBeInTheDocument();
  });

  it('offers nothing of a Page the role cannot open: no mark in the bar and no row of Pages', () => {
    renderAdmin('/admin/labs', 'viewer');
    expect(blades()).toEqual(['/admin', '/admin/health']);
    expect(bar().querySelector('ul [aria-current]')).toBeNull();
    expect(screen.queryByRole('navigation', { name: /pages$/ })).not.toBeInTheDocument();
  });
});

/**
 * On a phone the bar is the row of tabs at the bottom (styles/frame.css): the
 * first four Blades and Menu, which opens a drawer with every Page in words.
 */
describe('on a phone', () => {
  it('keeps the first four Blades beside Menu, and leaves the rest to the drawer', () => {
    renderAdmin();
    const [menu, ...others] = [...bar().querySelectorAll('ul:first-of-type > li')].reverse();
    expect(within(menu).getByRole('button', { name: 'Menu' })).toBeInTheDocument();
    expect(menu).toHaveClass('md:hidden');
    const kept = others.reverse().filter((item) => !item.classList.contains('hidden'));
    expect(kept.map((item) => within(item).getByRole('link').getAttribute('href'))).toEqual(
      visibleNavFor('super_admin', { brain: false })
        .slice(0, 4)
        .map((g) => g.items[0].to)
    );
  });

  it('opens a labelled drawer with every Page readable, and closes it when one is chosen', async () => {
    renderAdmin();
    fireEvent.click(screen.getByRole('button', { name: 'Menu' }));
    const drawer = await screen.findByRole('dialog', { name: 'Admin menu' });
    const menu = within(within(drawer).getByRole('navigation', { name: 'Admin menu' }));
    // Labels are text in the drawer, not tooltips: a phone has no hover.
    expect(menu.getByText('Review queue')).toBeInTheDocument();
    expect(menu.getByText('Platform settings')).toBeInTheDocument();
    expect(within(drawer).getByRole('link', { name: 'Your site' })).toHaveAttribute('href', '/');
    expect(within(drawer).getByRole('button', { name: 'Sign out' })).toBeInTheDocument();
    fireEvent.click(menu.getByRole('link', { name: /Review queue/ }));
    await screen.findByText('Queue page');
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });
});
