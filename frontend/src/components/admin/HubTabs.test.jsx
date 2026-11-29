/**
 * The shared hub tab bar: the ARIA tabs contract every hub relies on.
 */
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

import HubTabs, { listedInSidebar, nextTabIndex } from './HubTabs';
import { SidebarTabsContext } from '@/components/admin/shell/TabSidebar';

const TABS = [
  { id: 'one', label: 'One' },
  { id: 'two', label: 'Two' },
  { id: 'three', label: 'Three' },
];

function Harness({ active = 'one', onSelect = vi.fn() }) {
  return (
    <HubTabs tabs={TABS} active={active} onSelect={onSelect} idPrefix="demo" label="Demo hub">
      <p>content of {active}</p>
    </HubTabs>
  );
}

describe('nextTabIndex', () => {
  it('wraps arrows and jumps with Home and End', () => {
    expect(nextTabIndex('ArrowRight', 2, 3)).toBe(0);
    expect(nextTabIndex('ArrowLeft', 0, 3)).toBe(2);
    expect(nextTabIndex('Home', 1, 3)).toBe(0);
    expect(nextTabIndex('End', 0, 3)).toBe(2);
    expect(nextTabIndex('Enter', 0, 3)).toBeNull();
  });
});

describe('HubTabs', () => {
  it('links each tab to the one panel, which is labelled by the selected tab', () => {
    render(<Harness active="two" />);
    const tablist = screen.getByRole('tablist', { name: 'Demo hub' });
    expect(tablist).toBeTruthy();
    const selected = screen.getByRole('tab', { selected: true });
    expect(selected.textContent).toBe('Two');
    expect(selected.id).toBe('demo-tab-two');
    for (const tab of screen.getAllByRole('tab')) {
      expect(tab.getAttribute('aria-controls')).toBe('demo-tabpanel');
    }
    const panel = screen.getByRole('tabpanel');
    expect(panel.id).toBe('demo-tabpanel');
    expect(panel.getAttribute('aria-labelledby')).toBe('demo-tab-two');
    expect(panel.textContent).toBe('content of two');
  });

  it('puts only the selected tab in the Tab order, and moves with the keyboard', () => {
    const onSelect = vi.fn();
    render(<Harness active="one" onSelect={onSelect} />);
    const [one, two, three] = screen.getAllByRole('tab');
    expect(one.getAttribute('tabindex')).toBe('0');
    expect(two.getAttribute('tabindex')).toBe('-1');
    fireEvent.keyDown(one, { key: 'ArrowRight' });
    expect(onSelect).toHaveBeenLastCalledWith('two');
    expect(document.activeElement).toBe(two);
    // A held key repeats before `active` changes: it must keep moving from focus.
    fireEvent.keyDown(two, { key: 'ArrowRight' });
    expect(onSelect).toHaveBeenLastCalledWith('three');
    expect(document.activeElement).toBe(three);
    fireEvent.keyDown(one, { key: 'End' });
    expect(onSelect).toHaveBeenLastCalledWith('three');
    expect(document.activeElement).toBe(three);
    fireEvent.click(two);
    expect(onSelect).toHaveBeenLastCalledWith('two');
  });

  it('lays the tabs out as a grid, and marks the selected tab by its fill', () => {
    render(<Harness active="two" />);
    const tablist = screen.getByRole('tablist');
    // No sideways scroll strip: a grid of equal cells keeps every tab on screen.
    expect(tablist.className).not.toContain('overflow-x-auto');
    expect(tablist.className).toContain('grid-cols-[repeat(auto-fit,');
    // The tabs are the grid's own cells, so the columns line up on every row.
    expect([...tablist.children].every((child) => child.getAttribute('role') === 'tab')).toBe(true);
    const [one, two] = screen.getAllByRole('tab');
    expect(two.className).toContain('bg-primary');
    expect(one.className).not.toContain('bg-primary');
    // Every tab has a visible keyboard focus ring.
    for (const tab of screen.getAllByRole('tab')) {
      expect(tab.className).toContain('focus-visible:outline-2');
    }
  });

  it('follows the selection it is given, as a ?tab= link changes it', () => {
    const { rerender } = render(<Harness active="one" />);
    expect(screen.getByRole('tab', { selected: true }).textContent).toBe('One');
    rerender(<Harness active="three" />);
    expect(screen.getByRole('tab', { selected: true }).textContent).toBe('Three');
    expect(screen.getByRole('tabpanel').getAttribute('aria-labelledby')).toBe('demo-tab-three');
  });

  it('wraps ArrowLeft from the first tab to the last, and Home goes back', () => {
    const onSelect = vi.fn();
    render(<Harness active="one" onSelect={onSelect} />);
    const [one, , three] = screen.getAllByRole('tab');
    fireEvent.keyDown(one, { key: 'ArrowLeft' });
    expect(onSelect).toHaveBeenLastCalledWith('three');
    expect(document.activeElement).toBe(three);
    fireEvent.keyDown(three, { key: 'Home' });
    expect(onSelect).toHaveBeenLastCalledWith('one');
    expect(document.activeElement).toBe(one);
  });
});

/**
 * Inside the admin shell the Tabs sidebar lists a Page's tabs from `md` up,
 * so the in-page tray is hidden at that width, and only then.
 */
describe('beside the shell’s Tabs sidebar', () => {
  /** The shell's side: it keeps the handler the tab bar registers, and drops it when withdrawn. */
  function shellSide() {
    const held = { current: null };
    const registerSelect = (onSelect) => {
      held.current = onSelect;
      return () => {
        if (held.current === onSelect) held.current = null;
      };
    };
    return { held, registerSelect };
  }

  const inShell = (tabs, onSelect) => {
    const shell = shellSide();
    const value = tabs === null ? null : { tabs, registerSelect: shell.registerSelect };
    const wrap = (handler) => (
      <SidebarTabsContext.Provider value={value}>
        <Harness onSelect={handler} />
      </SidebarTabsContext.Provider>
    );
    const view = render(wrap(onSelect));
    return { ...shell, view, rerender: (handler) => view.rerender(wrap(handler)) };
  };

  it('hides the tray from md up when the sidebar lists exactly these tabs', () => {
    inShell(TABS.map(({ id, label }) => ({ id, label })));
    expect(screen.getByRole('tablist').className).toMatch(/(^|\s)md:hidden(\s|$)/);
    // Still in the document: the panel is labelled by its tab, and a phone uses the tray.
    expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-labelledby', 'demo-tab-one');
  });

  it('stays on screen for any other list: none, another Page’s, a subset, another order', () => {
    for (const tabs of [null, [], [{ id: 'other' }], TABS.slice(0, 2), [...TABS].reverse()]) {
      const { view, held } = inShell(tabs);
      expect(screen.getByRole('tablist').className).not.toContain('md:hidden');
      // And a bar the sidebar is not showing never takes over the sidebar's clicks.
      expect(held.current).toBeNull();
      view.unmount();
    }
  });

  it('registers its own onSelect with the sidebar, the latest one, and withdraws it when it goes', () => {
    const first = vi.fn();
    const second = vi.fn();
    const { held, view, rerender } = inShell(TABS, first);
    held.current('two');
    expect(first).toHaveBeenCalledWith('two');

    rerender(second);
    held.current('three');
    expect(second).toHaveBeenCalledWith('three');
    expect(first).toHaveBeenCalledTimes(1);

    view.unmount();
    expect(held.current).toBeNull();
  });

  it('compares by id, in order', () => {
    expect(listedInSidebar(TABS, TABS)).toBe(true);
    expect(listedInSidebar([{ id: 'one' }, { id: 'two' }, { id: 'three' }], TABS)).toBe(true);
    expect(listedInSidebar(undefined, TABS)).toBe(false);
    expect(listedInSidebar('one,two,three', TABS)).toBe(false);
  });
});
