/**
 * The admin command palette (AP-F13, #937). What must hold: Ctrl-K, Cmd-K
 * and Search in the menu open a labelled dialog with focus in the search box; typing
 * filters the registry pages; the arrow keys move the highlight and Enter
 * opens it; the content search asks the API once per pause in typing and its
 * results open the editor; Escape closes.
 */
import React, { useState } from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import CommandPalette, {
  CONTENT_SEARCH_LIMIT,
  CONTENT_SEARCH_MAX_LENGTH,
  canSearchContent,
  filterPages,
  pagesFor,
} from './CommandPalette';
import { NAV_ITEMS, visibleNavFor } from '@/config/adminNav';
import { AdminRoleProvider } from '@/hooks/useAdminRole';

const listContentItems = vi.fn();
vi.mock('@/lib/api', () => ({ listContentItems: (...args) => listContentItems(...args) }));

/** The router's current path, printed so a test can read where Enter or a click went. */
function Probe() {
  const { pathname, search } = useLocation();
  return (
    <>
      <output data-testid="location">{pathname}</output>
      <output data-testid="address">{`${pathname}${search}`}</output>
    </>
  );
}

/** What the shell keeps: whether the palette is open, and the button in the menu that opens it. */
function Shell() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Search
      </button>
      <CommandPalette open={open} onOpenChange={setOpen} debounceMs={30} />
    </>
  );
}

/** The palette under `role`, as AdminLayout mounts it inside the guard's role provider. */
function renderPalette(role = 'super_admin') {
  return render(
    <AdminRoleProvider value={role}>
      <MemoryRouter initialEntries={['/admin/labs']}>
        <Routes>
          <Route
            path="*"
            element={
              <>
                <Shell />
                <Probe />
              </>
            }
          />
        </Routes>
      </MemoryRouter>
    </AdminRoleProvider>
  );
}

/** K with a modifier, pressed on the window, where the palette listens. */
const pressShortcut = (modifier = { ctrlKey: true }) =>
  fireEvent.keyDown(window, { key: 'k', ...modifier });
/** The palette's search box, by its accessible name. */
const input = () =>
  screen.getByRole('combobox', { name: 'Search pages, tabs, settings and content' });
/** Every option in the palette's listbox, in order. */
const options = () => within(screen.getByRole('listbox')).getAllByRole('option');
/** Set what the search box holds, as typing it would. */
const type = (value) => fireEvent.change(input(), { target: { value } });

beforeEach(() => {
  listContentItems.mockReset();
  listContentItems.mockResolvedValue([]);
});

describe('filterPages', () => {
  it('matches every typed word against the label, description and group', () => {
    expect(filterPages('').length).toBe(NAV_ITEMS.length);
    expect(filterPages('image gallery').map((i) => i.label)).toEqual(['Image gallery']);
    // Social hub's description also says "live pages": a description match
    // is a match, so a page is findable by what it does, not only its name.
    expect(filterPages('live pages').map((i) => i.label)).toEqual(['Live pages', 'Social hub']);
    expect(filterPages('pipeline').length).toBeGreaterThan(3);
    expect(filterPages('zzzz')).toEqual([]);
  });

  it('still finds a Page by the Blade it was under before the regrouping (2026-12-30)', () => {
    // Five Pages moved to another Blade. Each is found by the old Blade's
    // name as well as the new one, so the habit of typing it still works.
    const found = (query) => filterPages(query).map((i) => i.label);
    for (const label of ['New content', 'Drafts', 'Interviews']) {
      expect(found('pipeline'), label).toContain(label);
      expect(found('creative'), label).toContain(label);
    }
    expect(found('enhanced')).toContain('Blogs');
    expect(found('creative')).toContain('Blogs');
    expect(found('creative')).toContain('Prompt library');
    expect(found('ai prompt library')).toEqual(['Prompt library']);
    // The tag shows "Creative, was Pipeline"; the word "was" is not searched.
    expect(found('was')).toEqual([]);
    expect(found('was pipeline')).toEqual([]);
    // A Page that never moved is not found under a Blade it was never in.
    expect(found('pipeline')).not.toContain('Labs');
  });

  it('still finds a renamed Page by the product name it used to carry (#1951)', () => {
    // Three Pages lost a vendor's name from their label. Each keeps the name
    // in its description, so typing the old name still finds the Page.
    expect(filterPages('cloudflare').map((i) => i.label)).toContain('Networking');
    expect(filterPages('search console').map((i) => i.label)).toContain('Search insights');
    expect(filterPages('linkie').map((i) => i.label)).toContain('Link hub');
  });
});

describe('CommandPalette', () => {
  it('opens on Ctrl-K and Cmd-K, from the button, as a labelled dialog with focus in the box', async () => {
    renderPalette();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    pressShortcut({ ctrlKey: true });
    const dialog = await screen.findByRole('dialog', {
      name: 'Go to a page, tab or setting, or open content',
    });
    expect(dialog).toBeInTheDocument();
    await waitFor(() => expect(input()).toHaveFocus());
    expect(input()).toHaveAttribute('aria-controls', screen.getByRole('listbox').id);

    pressShortcut({ ctrlKey: true });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    pressShortcut({ metaKey: true });
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    fireEvent.keyDown(input(), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  });

  it('lists every registry page until something is typed, then filters them', async () => {
    renderPalette();
    pressShortcut();
    await screen.findByRole('dialog');
    expect(options()).toHaveLength(NAV_ITEMS.filter((i) => !i.requiresBrain).length);

    type('live');
    const shown = options().map((o) => o.textContent);
    expect(shown.some((text) => text.startsWith('Live pages'))).toBe(true);
    expect(shown.some((text) => text.startsWith('Home'))).toBe(false);
  });

  it('moves the highlight with the arrow keys and opens the page on Enter', async () => {
    renderPalette();
    pressShortcut();
    await screen.findByRole('dialog');

    // Four hubs, in registry order: Newsletter, Social, Link, Recording.
    type('hub');
    expect(options().length).toBeGreaterThan(1);
    expect(options()[0]).toHaveTextContent('Newsletter hub');
    expect(options()[0]).toHaveAttribute('aria-selected', 'true');
    expect(input()).toHaveAttribute('aria-activedescendant', options()[0].id);

    fireEvent.keyDown(input(), { key: 'ArrowDown' });
    expect(options()[0]).toHaveAttribute('aria-selected', 'false');
    expect(options()[1]).toHaveAttribute('aria-selected', 'true');
    expect(input()).toHaveAttribute('aria-activedescendant', options()[1].id);
    fireEvent.keyDown(input(), { key: 'ArrowUp' });
    expect(options()[0]).toHaveAttribute('aria-selected', 'true');

    fireEvent.keyDown(input(), { key: 'Enter' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByTestId('location')).toHaveTextContent('/admin/newsletter-hub');
  });

  it('asks the API once per pause in typing, never for one character, and opens a result in the editor', async () => {
    listContentItems.mockResolvedValue([
      {
        id: 'c 1',
        Title: 'Azure networking, explained',
        'Cloud Provider': 'Azure',
        contentStatus: 'published',
      },
    ]);
    renderPalette();
    pressShortcut();
    await screen.findByRole('dialog');

    type('a');
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(listContentItems).not.toHaveBeenCalled();

    type('az');
    type('azu');
    type('azur');
    const result = await screen.findByRole('option', { name: /Azure networking, explained/ });
    expect(listContentItems).toHaveBeenCalledTimes(1);
    expect(listContentItems).toHaveBeenCalledWith({ search: 'azur', limit: CONTENT_SEARCH_LIMIT });
    expect(result).toHaveTextContent('Azure · published');
    expect(result).toHaveTextContent('Content');

    fireEvent.click(result);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByTestId('location')).toHaveTextContent('/admin/editor/c%201');
  });

  it('says when no content matches, and shows a refusal rather than an empty list', async () => {
    renderPalette();
    pressShortcut();
    await screen.findByRole('dialog');

    type('nothing');
    // The line reads "Searching content…" until the answer lands.
    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent('No content is titled like that.')
    );

    listContentItems.mockRejectedValue(new Error('HTTP 503'));
    type('nothing at all');
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('HTTP 503'));
  });

  it('asks the API only for 2 to 100 trimmed characters, and says so past the limit', async () => {
    // The list route answers 400 for a trimmed term over 100 characters
    // (cms-content.js LIST_SEARCH_MAX_CHARS, #1184); the palette never sends
    // one, and says why there are no content results instead.
    expect(CONTENT_SEARCH_MAX_LENGTH).toBe(100);
    renderPalette();
    pressShortcut();
    await screen.findByRole('dialog');

    type(`  ${'a'.repeat(101)}  `);
    expect(screen.getByRole('status')).toHaveTextContent(
      'Content search takes up to 100 characters; shorten it to search content.'
    );
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(listContentItems).not.toHaveBeenCalled();

    // Exactly 100 once trimmed, padding and all: asked, with the trimmed term.
    const hundred = 'b'.repeat(100);
    type(`   ${hundred}   `);
    await waitFor(() => expect(listContentItems).toHaveBeenCalledTimes(1));
    expect(listContentItems).toHaveBeenCalledWith({ search: hundred, limit: CONTENT_SEARCH_LIMIT });
    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent('No content is titled like that.')
    );

    // One trimmed character is below the floor, padded or not.
    listContentItems.mockClear();
    type('   c   ');
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(listContentItems).not.toHaveBeenCalled();
  });

  /**
   * The palette is cut to the role the way the menu is (AP-F4, #928): it is
   * not a way round the menu to a page the server refuses the role.
   */
  it('lists a viewer the menu’s pages only, and never asks the content search', async () => {
    expect(pagesFor('viewer').map((i) => i.label)).toEqual(['Home', 'Health']);
    expect(canSearchContent('viewer')).toBe(false);
    renderPalette('viewer');
    pressShortcut();
    await screen.findByRole('dialog');

    expect(options().map((o) => o.textContent)).toEqual([
      expect.stringMatching(/^Home/),
      expect.stringMatching(/^Health/),
    ]);
    expect(input()).toHaveAttribute('placeholder', 'Page, tab or setting…');
    type('azure');
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(listContentItems).not.toHaveBeenCalled();
    expect(screen.getByRole('status')).toHaveTextContent('No page, tab or setting matches.');
  });

  it('lists an editor every page but Publish, and searches content for it', async () => {
    expect(canSearchContent('editor')).toBe(true);
    renderPalette('editor');
    pressShortcut();
    await screen.findByRole('dialog');

    const editorPages = visibleNavFor('editor').flatMap((g) => g.items);
    expect(options()).toHaveLength(editorPages.length);
    type('publish');
    // The Publish Page is not offered. Tabs named Published and Publishing
    // are, since the search lists Tabs too, so the pattern is the Page's name
    // followed by its sentence, which starts with a capital.
    expect(options().map((o) => o.textContent)).not.toContainEqual(
      expect.stringMatching(/^Publish(?![a-z])/)
    );
    await waitFor(() =>
      expect(options().map((o) => o.textContent)).toContainEqual(
        expect.stringMatching(/^PublishedNewsletter hub → PublishedTab$/)
      )
    );
    await waitFor(() => expect(listContentItems).toHaveBeenCalledTimes(1));
  });

  it('reads a missing role as the viewer’s, as the menu does', () => {
    expect(pagesFor(null)).toEqual(pagesFor('viewer'));
    expect(canSearchContent(null)).toBe(false);
  });

  it('forgets the query when closed, so the next opening lists every page', async () => {
    renderPalette();
    pressShortcut();
    await screen.findByRole('dialog');
    type('live');
    expect(options().length).toBeLessThan(NAV_ITEMS.length);

    pressShortcut();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    pressShortcut();
    await screen.findByRole('dialog');
    expect(input()).toHaveValue('');
    expect(options()).toHaveLength(NAV_ITEMS.filter((i) => !i.requiresBrain).length);
  });
});

/**
 * Tabs and settings by name (2026-12-30). The index they come from is tested
 * in config/adminSearchIndex.test.js; these are the palette showing it. The
 * palette loads the index when it first opens, so each test waits for a Tab
 * or a setting to appear before it reads the list.
 */
describe('Tabs and settings in the palette', () => {
  /** What every option says, in order: its name, where it is, and its kind. */
  const texts = () => options().map((o) => o.textContent);
  /** Open the palette as `role` and wait until the index has loaded. */
  async function openLoaded(role) {
    renderPalette(role);
    pressShortcut();
    await screen.findByRole('dialog');
    // Health is every role's Page, so its Checks Tab shows the index is in.
    type('checks');
    await screen.findByRole('option', { name: /Health → Checks/ });
    type('');
  }

  it('lists no Tab or setting until two characters are typed', async () => {
    await openLoaded();
    expect(texts().some((text) => /(Tab|Setting)$/.test(text))).toBe(false);
    type('d');
    expect(texts().some((text) => /(Tab|Setting)$/.test(text))).toBe(false);
    type('dn');
    expect(texts()).toContain('DNSNetworking → DNSTab');
  });

  it('loads the index when the palette opens, and still lists Pages before it arrives', async () => {
    renderPalette();
    pressShortcut();
    await screen.findByRole('dialog');
    type('dns');
    // The Page is there at once; the Tab follows when the index has loaded.
    expect(texts()[0]).toMatch(/^Networking/);
    expect(await screen.findByRole('option', { name: /Networking → DNS/ })).toBeInTheDocument();
  });

  it('finds a Tab by its name, says the Page it is on, and opens the Page on that Tab', async () => {
    await openLoaded();
    type('dns');
    // Networking's own sentence names DNS, so the Page is listed first.
    expect(texts()).toEqual([expect.stringMatching(/^Networking/), 'DNSNetworking → DNSTab']);
    fireEvent.keyDown(input(), { key: 'ArrowDown' });
    fireEvent.keyDown(input(), { key: 'Enter' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByTestId('address')).toHaveTextContent('/admin/networking?tab=dns');
  });

  it('finds a setting by its name and opens the Tab that holds it', async () => {
    await openLoaded();
    type('podcast voices');
    expect(texts()).toEqual(['Podcast voicesPlatform settings → AudioSetting']);
    expect(screen.queryByRole('status')).not.toHaveTextContent('No page');
    fireEvent.keyDown(input(), { key: 'Enter' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByTestId('address')).toHaveTextContent('/admin/platform-settings?tab=audio');
  });

  it('puts Pages first, then Tabs and settings, and the arrows reach them and keep them in view', async () => {
    // jsdom has no scrollIntoView; the palette calls it only where it exists.
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = scrolled;
    try {
      await openLoaded();
      type('reminders');
      const shown = texts();
      // Platform settings names reminders in its sentence, so the Page leads.
      expect(shown[0]).toMatch(/^Platform settings/);
      expect(shown).toContain('Alerts and remindersPlatform settings → Alerts and remindersTab');
      const tabRow = options().find((o) => o.textContent.endsWith('Alerts and remindersTab'));
      const steps = options().indexOf(tabRow);
      expect(steps).toBeGreaterThan(0);
      scrolled.mockClear();
      for (let step = 0; step < steps; step += 1) {
        fireEvent.keyDown(input(), { key: 'ArrowDown' });
      }
      expect(tabRow).toHaveAttribute('aria-selected', 'true');
      expect(input()).toHaveAttribute('aria-activedescendant', tabRow.id);
      // The highlighted row is asked to come into view, moving the list only as far as needed.
      expect(scrolled).toHaveBeenLastCalledWith({ block: 'nearest' });
      expect(scrolled.mock.contexts.at(-1)).toBe(tabRow);
    } finally {
      delete Element.prototype.scrollIntoView;
    }
  });

  it('offers a viewer no Tab or setting of a Page a viewer cannot open', async () => {
    await openLoaded('viewer');
    // Health is a viewer's Page, so its Tabs are offered.
    type('checks');
    expect(texts()).toEqual(['ChecksHealth → ChecksTab']);
    // Platform settings and Networking are not.
    for (const query of ['dns', 'podcast voices', 'reminders', 'keys']) {
      type(query);
      expect(screen.queryAllByRole('option'), query).toEqual([]);
    }
  });

  it('keeps the name of a Tab the Calendar hides from an editor out of the editor’s search', async () => {
    await openLoaded('editor');
    type('calendars');
    // "Your other calendars" is the owner's Tab. The Calendar's other Tabs are an editor's.
    expect(screen.queryAllByRole('option')).toEqual([]);
    type('waiting for');
    expect(texts()).toContain('Waiting for a dateCalendar → Waiting for a dateTab');
  });

  it('offers the owner that Tab, once', async () => {
    await openLoaded('super_admin');
    type('calendars');
    expect(texts().filter((text) => text.includes('Your other calendars'))).toEqual([
      'Your other calendarsCalendar → Your other calendarsTab',
    ]);
  });
});
