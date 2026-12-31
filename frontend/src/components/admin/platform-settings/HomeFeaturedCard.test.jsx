/**
 * The home page's featured items on Admin → Platform settings → Content
 * defaults: loaded and saved through the platform-settings route, saved
 * under the version it read, reordered and removed from the keyboard, held
 * to each section's bound, busy while it saves, and calm against a server
 * that does not have the setting yet (404).
 */
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const getJSON = vi.fn();
const sendJSON = vi.fn();
vi.mock('@/lib/api', () => ({
  getJSON: (...args) => getJSON(...args),
  sendJSON: (...args) => sendJSON(...args),
}));
vi.mock('@/hooks/useAuthReady', () => ({ useAuthReady: () => ({ authReady: true }) }));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));

import {
  DEFAULT_HOME_ITEMS,
  HOME_FEATURED_CHOICES,
  HOME_FEATURED_NOT_OFFERED,
  HOME_FEATURED_SECTIONS,
} from '@/components/home/homeFeatured';
import { BLUEPRINTS_BY_PROVIDER } from '@/data/blueprintCatalogue';
import HomeFeaturedCard, {
  NOT_AVAILABLE_YET,
  SECTION_WORDS,
  focusAfter,
  refKey,
} from './HomeFeaturedCard';

const ROUTE = 'cms/platform-settings/home-featured';
const [DESIGN_A, DESIGN_B, DESIGN_C, DESIGN_D] = HOME_FEATURED_CHOICES.designs;
const [TOOL_A, TOOL_B] = HOME_FEATURED_CHOICES.tools;
const words = (choice) => (choice.group ? `${choice.group}: ${choice.label}` : choice.label);

const stored = (value, extra = {}) => ({
  value,
  exists: true,
  stored: 'valid',
  etag: '"v1"',
  ...extra,
});
const section = async (name) => screen.findByTestId(`home-featured-${name}`);
const rows = (box) =>
  within(box)
    .queryAllByRole('listitem')
    .map((row) => row.firstChild.textContent);
const save = () => fireEvent.click(screen.getByRole('button', { name: /save/i }));

beforeEach(() => {
  getJSON.mockReset();
  sendJSON.mockReset().mockImplementation(async (_route, _method, body) => ({
    value: body,
    etag: '"v2"',
  }));
});

describe('HomeFeaturedCard', () => {
  it('names each section as the home page does, with the same bounds as the server', async () => {
    getJSON.mockResolvedValue(stored({ designs: [], tools: [] }));
    render(<HomeFeaturedCard />);
    const designs = await section('designs');
    expect(getJSON).toHaveBeenCalledWith(ROUTE);
    expect(designs).toHaveTextContent(`${SECTION_WORDS.designs.title} (up to 3)`);
    expect(await section('tools')).toHaveTextContent(`${SECTION_WORDS.tools.title} (up to 4)`);
    expect(Object.keys(SECTION_WORDS)).toEqual(Object.keys(HOME_FEATURED_SECTIONS));
  });

  it('says what the home page shows while nothing is chosen', async () => {
    getJSON.mockResolvedValue(stored({ designs: [], tools: [] }, { exists: false }));
    render(<HomeFeaturedCard />);
    const designs = await section('designs');
    expect(rows(designs)).toEqual([]);
    for (const item of DEFAULT_HOME_ITEMS.designs) expect(designs).toHaveTextContent(item.title);
  });

  it('shows the stored choices in order, by provider and name', async () => {
    getJSON.mockResolvedValue(
      stored({ designs: [DESIGN_B.ref, DESIGN_A.ref], tools: [TOOL_A.ref] })
    );
    render(<HomeFeaturedCard />);
    expect(rows(await section('designs'))).toEqual([words(DESIGN_B), words(DESIGN_A)]);
    expect(rows(await section('tools'))).toEqual([TOOL_A.label]);
  });

  it('adds a design from the pick list, which then no longer offers it', async () => {
    getJSON.mockResolvedValue(stored({ designs: [], tools: [] }));
    render(<HomeFeaturedCard />);
    const designs = await section('designs');
    const pick = within(designs).getByLabelText('Add a design');
    const add = within(designs).getByRole('button', { name: 'Add' });
    expect(add).toBeDisabled();
    fireEvent.change(pick, { target: { value: DESIGN_C.key } });
    fireEvent.click(add);
    expect(rows(designs)).toEqual([words(DESIGN_C)]);
    expect(within(pick).queryByRole('option', { name: DESIGN_C.label })?.value).not.toBe(
      DESIGN_C.key
    );
    expect(pick).toHaveValue('');
  });

  it('groups the designs by provider and offers the tools as one list', async () => {
    getJSON.mockResolvedValue(stored({ designs: [], tools: [] }));
    render(<HomeFeaturedCard />);
    const pick = within(await section('designs')).getByLabelText('Add a design');
    const groups = [...pick.querySelectorAll('optgroup')].map((group) => group.label);
    expect(groups).toEqual([...new Set(HOME_FEATURED_CHOICES.designs.map((c) => c.group))]);
    const tools = within(await section('tools')).getByLabelText('Add a tool');
    expect(tools.querySelectorAll('optgroup')).toHaveLength(0);
    expect(within(tools).getAllByRole('option')).toHaveLength(
      HOME_FEATURED_CHOICES.tools.length + 1
    );
  });

  it('stops at what a section holds', async () => {
    getJSON.mockResolvedValue(
      stored({ designs: [DESIGN_A.ref, DESIGN_B.ref, DESIGN_C.ref], tools: [] })
    );
    render(<HomeFeaturedCard />);
    const designs = await section('designs');
    expect(within(designs).getByLabelText('Add a design')).toBeDisabled();
    expect(within(designs).getByRole('option', { name: 'This section holds 3' })).toBeTruthy();
    expect(within(designs).getByRole('button', { name: 'Add' })).toBeDisabled();
  });

  it('moves an item up and down and takes one out', async () => {
    getJSON.mockResolvedValue(
      stored({ designs: [DESIGN_A.ref, DESIGN_B.ref, DESIGN_C.ref], tools: [] })
    );
    render(<HomeFeaturedCard />);
    const designs = await section('designs');
    const button = (name) => within(designs).getByRole('button', { name });
    expect(button(`Move ${words(DESIGN_A)} up`)).toBeDisabled();
    expect(button(`Move ${words(DESIGN_C)} down`)).toBeDisabled();
    fireEvent.click(button(`Move ${words(DESIGN_C)} up`));
    expect(rows(designs)).toEqual([words(DESIGN_A), words(DESIGN_C), words(DESIGN_B)]);
    fireEvent.click(button(`Move ${words(DESIGN_A)} down`));
    expect(rows(designs)).toEqual([words(DESIGN_C), words(DESIGN_A), words(DESIGN_B)]);
    fireEvent.click(button(`Remove ${words(DESIGN_A)}`));
    expect(rows(designs)).toEqual([words(DESIGN_C), words(DESIGN_B)]);
  });

  it('is reachable from the keyboard: every control is a named button or a labelled pull-down in the tab order', async () => {
    getJSON.mockResolvedValue(stored({ designs: [DESIGN_A.ref, DESIGN_B.ref], tools: [] }));
    render(<HomeFeaturedCard />);
    const designs = await section('designs');
    const controls = [...designs.querySelectorAll('button, select')];
    expect(controls).toHaveLength(8);
    for (const control of controls) {
      expect(control.getAttribute('tabindex')).toBeNull();
      expect(control).toHaveAccessibleName();
      if (control.tagName === 'BUTTON') expect(control).toHaveAttribute('type', 'button');
    }
    const up = within(designs).getByRole('button', { name: `Move ${words(DESIGN_B)} up` });
    up.focus();
    expect(document.activeElement).toBe(up);
  });

  describe('where the keyboard is left after a press', () => {
    const three = () =>
      getJSON.mockResolvedValue(
        stored({ designs: [DESIGN_A.ref, DESIGN_B.ref, DESIGN_C.ref], tools: [] })
      );
    const press = (designs, name) => {
      const control = within(designs).getByRole('button', { name });
      control.focus();
      fireEvent.click(control);
    };
    const focused = () => document.activeElement;

    it('after Remove, is on the Remove button of the row that took its place', async () => {
      three();
      render(<HomeFeaturedCard />);
      const designs = await section('designs');
      press(designs, `Remove ${words(DESIGN_A)}`);
      await waitFor(() => expect(focused()).toHaveAccessibleName(`Remove ${words(DESIGN_B)}`));
    });

    it('after Remove on the last row, is on the Remove button of the new last row', async () => {
      three();
      render(<HomeFeaturedCard />);
      const designs = await section('designs');
      press(designs, `Remove ${words(DESIGN_C)}`);
      await waitFor(() => expect(focused()).toHaveAccessibleName(`Remove ${words(DESIGN_B)}`));
    });

    it('after the last item is removed, is on the Add pull-down', async () => {
      getJSON.mockResolvedValue(stored({ designs: [DESIGN_A.ref], tools: [] }));
      render(<HomeFeaturedCard />);
      const designs = await section('designs');
      press(designs, `Remove ${words(DESIGN_A)}`);
      await waitFor(() => expect(focused()).toBe(within(designs).getByLabelText('Add a design')));
    });

    it('after a move that leaves the button usable, stays on the moved row’s button', async () => {
      three();
      render(<HomeFeaturedCard />);
      const designs = await section('designs');
      press(designs, `Move ${words(DESIGN_C)} up`);
      await waitFor(() => expect(focused()).toHaveAccessibleName(`Move ${words(DESIGN_C)} up`));
      expect(focused()).not.toBeDisabled();
    });

    it('after a move to the top, which switches Up off, is on the next row’s Up button', async () => {
      three();
      render(<HomeFeaturedCard />);
      const designs = await section('designs');
      press(designs, `Move ${words(DESIGN_B)} up`);
      await waitFor(() => expect(focused()).toHaveAccessibleName(`Move ${words(DESIGN_A)} up`));
      expect(focused()).not.toBeDisabled();
    });

    it('after a move to the bottom, which switches Down off, is on the row above’s Down button', async () => {
      three();
      render(<HomeFeaturedCard />);
      const designs = await section('designs');
      press(designs, `Move ${words(DESIGN_B)} down`);
      await waitFor(() => expect(focused()).toHaveAccessibleName(`Move ${words(DESIGN_C)} down`));
      expect(focused()).not.toBeDisabled();
    });

    it('keeps the place when a button is pressed the moment the list appears', async () => {
      three();
      const moved = `Move ${words(DESIGN_C)} up`;
      // Pressed as soon as the list is in the page, before React has run the
      // work it leaves for after a draw. That work must not use the place up.
      const pressed = new Promise((resolve) => {
        const watcher = new MutationObserver(() => {
          const designs = screen.queryByTestId('home-featured-designs');
          if (!designs) return;
          watcher.disconnect();
          press(designs, moved);
          resolve();
        });
        watcher.observe(document.body, { childList: true, subtree: true });
      });
      render(<HomeFeaturedCard />);
      await pressed;
      await waitFor(() => expect(focused()).toHaveAccessibleName(moved));
    });

    it('works the place out from the list as it will be', () => {
      expect(focusAfter('remove', 0, 0)).toBeNull();
      expect(focusAfter('remove', 2, 2)).toEqual({ row: 1, action: 'remove' });
      expect(focusAfter('up', 0, 3)).toEqual({ row: 1, action: 'up' });
      expect(focusAfter('up', 1, 3)).toEqual({ row: 1, action: 'up' });
      expect(focusAfter('down', 2, 3)).toEqual({ row: 1, action: 'down' });
      expect(focusAfter('down', 1, 3)).toEqual({ row: 1, action: 'down' });
    });
  });

  it('says how many designs it cannot offer, and why, and says nothing of the kind for tools', async () => {
    getJSON.mockResolvedValue(stored({ designs: [], tools: [] }));
    render(<HomeFeaturedCard />);
    await section('designs');
    const all = Object.values(BLUEPRINTS_BY_PROVIDER).flat().length;
    expect(HOME_FEATURED_NOT_OFFERED.designs).toBe(all - HOME_FEATURED_CHOICES.designs.length);
    const line = screen.queryByTestId('home-featured-designs-not-offered');
    if (HOME_FEATURED_NOT_OFFERED.designs === 0) expect(line).toBeNull();
    else {
      expect(line).toHaveTextContent(
        `${HOME_FEATURED_NOT_OFFERED.designs} design${HOME_FEATURED_NOT_OFFERED.designs === 1 ? ' is' : 's are'} not offered here`
      );
    }
    expect(screen.queryByTestId('home-featured-tools-not-offered')).toBeNull();
  });

  it('saves the references alone, in order, under the version it read', async () => {
    getJSON.mockResolvedValue(stored({ designs: [DESIGN_A.ref], tools: [TOOL_B.ref, TOOL_A.ref] }));
    render(<HomeFeaturedCard />);
    const designs = await section('designs');
    fireEvent.change(within(designs).getByLabelText('Add a design'), {
      target: { value: DESIGN_D.key },
    });
    fireEvent.click(within(designs).getByRole('button', { name: 'Add' }));
    save();
    await waitFor(() => expect(sendJSON).toHaveBeenCalledTimes(1));
    expect(sendJSON).toHaveBeenCalledWith(
      ROUTE,
      'PUT',
      { designs: [DESIGN_A.ref, DESIGN_D.ref], tools: [TOOL_B.ref, TOOL_A.ref] },
      { headers: { 'If-Match': '"v1"' } }
    );
  });

  it('is busy while it saves: nothing can be changed and one save is sent', async () => {
    getJSON.mockResolvedValue(stored({ designs: [DESIGN_A.ref, DESIGN_B.ref], tools: [] }));
    let finish;
    sendJSON.mockImplementation(
      (_route, _method, body) =>
        new Promise((resolve) => {
          finish = () => resolve({ value: body, etag: '"v2"' });
        })
    );
    render(<HomeFeaturedCard />);
    const designs = await section('designs');
    save();
    await waitFor(() => expect(designs.closest('form')).toHaveAttribute('aria-busy', 'true'));
    for (const control of within(designs.closest('form')).getAllByRole('button')) {
      expect(control).toBeDisabled();
    }
    expect(within(designs).getByLabelText('Add a design')).toBeDisabled();
    save();
    finish();
    await waitFor(() => expect(designs.closest('form')).toHaveAttribute('aria-busy', 'false'));
    expect(sendJSON).toHaveBeenCalledTimes(1);
  });

  it('reloads what is stored when the save was refused as changed elsewhere', async () => {
    getJSON
      .mockResolvedValueOnce(stored({ designs: [DESIGN_A.ref], tools: [] }))
      .mockResolvedValueOnce(stored({ designs: [DESIGN_B.ref], tools: [] }, { etag: '"v9"' }));
    sendJSON.mockRejectedValue(Object.assign(new Error('Precondition Failed'), { status: 412 }));
    render(<HomeFeaturedCard />);
    await section('designs');
    save();
    await waitFor(() => expect(getJSON).toHaveBeenCalledTimes(2));
    await waitFor(async () => expect(rows(await section('designs'))).toEqual([words(DESIGN_B)]));
  });

  it('shows a stored item the site no longer has, says so, and lets it be removed', async () => {
    const gone = { provider: 'azure', slug: 'example-retired-design' };
    getJSON.mockResolvedValue(stored({ designs: [gone, DESIGN_A.ref], tools: [] }));
    render(<HomeFeaturedCard />);
    const designs = await section('designs');
    expect(designs).toHaveTextContent('No longer on the site');
    fireEvent.click(within(designs).getByRole('button', { name: `Remove ${refKey(gone)}` }));
    expect(rows(designs)).toEqual([words(DESIGN_A)]);
  });

  it('says the setting is not available yet against a server without it, and offers no form', async () => {
    getJSON.mockRejectedValue(Object.assign(new Error('Not Found'), { status: 404 }));
    render(<HomeFeaturedCard />);
    expect(await screen.findByTestId('home-featured-not-yet')).toHaveTextContent(NOT_AVAILABLE_YET);
    expect(screen.queryByRole('button', { name: /save/i })).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows any other failed load with a retry, and no form to save over the stored choice', async () => {
    getJSON.mockRejectedValueOnce(Object.assign(new Error('HTTP 500'), { status: 500 }));
    getJSON.mockResolvedValue(stored({ designs: [], tools: [] }));
    render(<HomeFeaturedCard />);
    expect((await screen.findByRole('alert')).textContent).toContain('HTTP 500');
    expect(screen.queryByRole('button', { name: /save/i })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Retry/ }));
    expect(await section('designs')).toBeTruthy();
  });
});
