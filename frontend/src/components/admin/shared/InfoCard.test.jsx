import { describe, expect, it } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import InfoCard, { cardPlacement, isOffScreen } from './InfoCard';

const renderCard = (props = {}) =>
  render(
    <div>
      <InfoCard label="About Health" {...props}>
        <span>What the platform reports about itself.</span>
        <a href="/admin/health?tab=report">Open the report</a>
      </InfoCard>
      <button type="button">Elsewhere</button>
    </div>
  );

const trigger = () => screen.getByRole('button', { name: 'About Health' });
// By its marker, not a role: other parts of the portal use `role="note"`.
const card = () => document.querySelector('[data-info-card]');

describe('InfoCard', () => {
  it('keeps the explanation off the page until asked', () => {
    renderCard();
    expect(card()).toBeNull();
    expect(screen.queryByText(/platform reports/)).not.toBeInTheDocument();
    expect(trigger()).toHaveAttribute('aria-expanded', 'false');
    expect(trigger()).not.toHaveAttribute('aria-controls');
  });

  it('opens on a press and says so, and a second press closes it', () => {
    renderCard();
    fireEvent.click(trigger());
    expect(card()).toHaveTextContent('What the platform reports about itself.');
    expect(trigger()).toHaveAttribute('aria-expanded', 'true');
    expect(trigger()).toHaveAttribute('aria-controls', card().id);

    fireEvent.click(trigger());
    expect(card()).toBeNull();
  });

  /**
   * Drawn inside the page, the card was only as high in the stack as the
   * header it sat in, and the search box and cards below showed through it
   * (seen on the live site, 2026-11-29). At the end of <body>, with a high
   * layer, nothing on the page can be drawn over it.
   */
  describe('on top of the page', () => {
    it('is drawn at the end of <body>, outside the button’s wrapper and whatever the wrapper is inside', () => {
      const { container } = renderCard();
      fireEvent.click(trigger());
      expect(card().parentElement).toBe(document.body);
      expect(container.contains(card())).toBe(false);
      expect(trigger()).toHaveAttribute('aria-controls', card().id);
    });

    it('is pinned to the screen on the layer dialogs use, so a dialog opened later is drawn over it', () => {
      // Not a higher layer: on one, the command palette (a z-50 dialog)
      // opened under the card. Being last in <body> is what puts the card
      // above the page; a dialog added after it is then above the card.
      renderCard();
      fireEvent.click(trigger());
      expect(card().className).toMatch(/(^|\s)fixed(\s|$)/);
      expect(card().className).toMatch(/(^|\s)z-50(\s|$)/);
      expect(card().className).not.toMatch(/(^|\s)z-(\[\d+\]|[6-9]\d|\d{3,})(\s|$)/);
      // And it paints its own solid background, so nothing shows through.
      expect(card().className).toMatch(/(^|\s)bg-popover(\s|$)/);
    });

    it('takes its card out of <body> when it closes and when the component goes', () => {
      const view = renderCard();
      fireEvent.click(trigger());
      fireEvent.click(trigger());
      expect(document.querySelectorAll('[data-info-card]')).toHaveLength(0);
      fireEvent.click(trigger());
      view.unmount();
      expect(document.querySelectorAll('[data-info-card]')).toHaveLength(0);
    });
  });

  describe('opened by keyboard', () => {
    it('moves focus into the card, which is named after its button, so it can be read', () => {
      // Most cards hold only text. With focus left on the button, the next
      // Tab went past the card and closed it before it had been reached.
      renderCard();
      trigger().focus();
      fireEvent.click(trigger());
      expect(card()).toHaveFocus();
      expect(card()).toHaveAttribute('role', 'group');
      expect(card()).toHaveAccessibleName('About Health');
      // Reachable by script and by a press, but not an extra Tab stop.
      expect(card()).toHaveAttribute('tabindex', '-1');
    });

    it('stays open while focus goes from the button to the card, and closes when Tab then moves on', () => {
      renderCard();
      fireEvent.click(trigger());
      fireEvent.blur(trigger(), { relatedTarget: card() });
      expect(card()).not.toBeNull();
      fireEvent.blur(card(), { relatedTarget: screen.getByRole('button', { name: 'Elsewhere' }) });
      expect(card()).toBeNull();
    });

    it('stays open on Shift+Tab back to its button', () => {
      renderCard();
      fireEvent.click(trigger());
      fireEvent.blur(card(), { relatedTarget: trigger() });
      expect(card()).not.toBeNull();
    });

    it('leaves focus on the button when a second press closes it', () => {
      renderCard();
      fireEvent.click(trigger());
      trigger().focus();
      fireEvent.click(trigger());
      expect(card()).toBeNull();
      expect(trigger()).toHaveFocus();
    });
  });

  /**
   * The card is drawn at the end of <body>, so left to the browser Tab would
   * skip it from the button and find nothing after it. These hold the order
   * to button, card, next control, as if the card sat beside its button.
   */
  describe('Tab', () => {
    const textOnly = () =>
      render(
        <div>
          <InfoCard label="About Health">Only words in here.</InfoCard>
          <button type="button">Elsewhere</button>
        </div>
      );
    /** Press Tab on whatever has focus; says whether the browser's own Tab was left to run. */
    const tab = (options = {}) =>
      fireEvent.keyDown(document.activeElement, { key: 'Tab', ...options });

    it('goes from the button into a text-only card', () => {
      textOnly();
      fireEvent.click(trigger());
      trigger().focus();
      expect(tab()).toBe(false);
      expect(card()).toHaveFocus();
    });

    it('goes from the button to the first link in a card that has one', () => {
      renderCard();
      fireEvent.click(trigger());
      trigger().focus();
      expect(tab()).toBe(false);
      expect(screen.getByRole('link', { name: 'Open the report' })).toHaveFocus();
    });

    it('closes a text-only card and carries on from the button, so the browser lands on what follows it', () => {
      textOnly();
      fireEvent.click(trigger());
      expect(card()).toHaveFocus();
      // Not prevented: the browser's Tab runs next, starting from the button.
      expect(tab()).toBe(true);
      expect(card()).toBeNull();
      expect(trigger()).toHaveFocus();
    });

    /** A card with two links and things Tab must skip between them. */
    const withLinks = () =>
      render(
        <div>
          <InfoCard label="About Health">
            <a href="/one">First</a>
            <button type="button" disabled>
              Disabled
            </button>
            <input type="hidden" defaultValue="x" />
            <span tabIndex={-1}>Not a stop</span>
            <a href="/two">Second</a>
          </InfoCard>
          <button type="button">Elsewhere</button>
        </div>
      );
    const link = (name) => screen.getByRole('link', { name });

    it('steps through a card’s links itself, in order, skipping what cannot take focus', () => {
      // Every step is made here and the browser's own Tab is stopped: Safari
      // skips links on Tab by default, and the card is last in the document.
      withLinks();
      fireEvent.click(trigger());
      expect(card()).toHaveFocus();
      expect(tab()).toBe(false);
      expect(link('First')).toHaveFocus();
      expect(tab()).toBe(false);
      expect(link('Second')).toHaveFocus();
      expect(card()).not.toBeNull();
    });

    it('closes the card from its last link and carries on from the button', () => {
      withLinks();
      fireEvent.click(trigger());
      link('Second').focus();
      // Not prevented: the browser's Tab runs next, starting from the button.
      expect(tab()).toBe(true);
      expect(card()).toBeNull();
      expect(trigger()).toHaveFocus();
    });

    it('steps back through the links with Shift+Tab, then to the button, with the card still open', () => {
      withLinks();
      fireEvent.click(trigger());
      link('Second').focus();
      expect(tab({ shiftKey: true })).toBe(false);
      expect(link('First')).toHaveFocus();
      expect(tab({ shiftKey: true })).toBe(false);
      expect(trigger()).toHaveFocus();
      expect(card()).not.toBeNull();
    });

    /** As when CSS hides it: the link is in the document but refuses focus. */
    const refusesFocus = (element) => {
      element.focus = () => {};
    };

    it('passes over a stop that will not take focus and reaches the one after it', () => {
      // Retrying the same refused stop on every Tab would leave the links
      // after it unreachable.
      withLinks();
      fireEvent.click(trigger());
      refusesFocus(link('First'));
      trigger().focus();
      expect(tab()).toBe(false);
      expect(link('Second')).toHaveFocus();
    });

    it('passes over it from the card itself too, and going backward', () => {
      withLinks();
      fireEvent.click(trigger());
      refusesFocus(link('First'));
      expect(card()).toHaveFocus();
      expect(tab()).toBe(false);
      expect(link('Second')).toHaveFocus();
      // Back from Second: First refuses, so the next thing back is the button.
      expect(tab({ shiftKey: true })).toBe(false);
      expect(trigger()).toHaveFocus();
      expect(card()).not.toBeNull();
    });

    it('lands on the card when no stop will take focus, rather than nowhere', () => {
      withLinks();
      fireEvent.click(trigger());
      refusesFocus(link('First'));
      refusesFocus(link('Second'));
      trigger().focus();
      expect(tab()).toBe(false);
      expect(card()).toHaveFocus();
      // And forward from there leaves the card, since nothing in it can be reached.
      expect(tab()).toBe(true);
      expect(card()).toBeNull();
      expect(trigger()).toHaveFocus();
    });

    it('goes back from the card to the button with Shift+Tab, and leaves the card open', () => {
      textOnly();
      fireEvent.click(trigger());
      expect(tab({ shiftKey: true })).toBe(false);
      expect(trigger()).toHaveFocus();
      expect(card()).not.toBeNull();
    });

    it('leaves Shift+Tab from the button, and Tab elsewhere on the page, to the browser', () => {
      textOnly();
      fireEvent.click(trigger());
      trigger().focus();
      expect(tab({ shiftKey: true })).toBe(true);
      screen.getByRole('button', { name: 'Elsewhere' }).focus();
      expect(tab()).toBe(true);
      expect(screen.getByRole('button', { name: 'Elsewhere' })).toHaveFocus();
    });

    it('is not steered while the card is closed', () => {
      textOnly();
      trigger().focus();
      expect(tab()).toBe(true);
      expect(trigger()).toHaveFocus();
    });
  });

  describe('Escape', () => {
    it('closes it and gives focus back to its button, from inside the card', () => {
      renderCard();
      fireEvent.click(trigger());
      const link = screen.getByRole('link', { name: 'Open the report' });
      link.focus();
      fireEvent.keyDown(link, { key: 'Escape' });
      expect(card()).toBeNull();
      expect(trigger()).toHaveFocus();
    });

    it('closes it when focus is nowhere in particular, as after a press on the page behind', () => {
      renderCard();
      fireEvent.click(trigger());
      card().blur();
      fireEvent.keyDown(document.body, { key: 'Escape' });
      expect(card()).toBeNull();
      expect(trigger()).toHaveFocus();
    });

    it('is not listened for while the card is closed', () => {
      renderCard();
      const elsewhere = screen.getByRole('button', { name: 'Elsewhere' });
      elsewhere.focus();
      fireEvent.keyDown(document.body, { key: 'Escape' });
      // Nothing stole focus: a closed card has no business with the key.
      expect(elsewhere).toHaveFocus();
    });
  });

  it('closes on a press outside it, and not on a press inside it', () => {
    renderCard();
    fireEvent.click(trigger());
    fireEvent.pointerDown(screen.getByText(/platform reports/));
    expect(card()).not.toBeNull();
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Elsewhere' }));
    expect(card()).toBeNull();
  });

  /**
   * A few older pop-up windows in the portal are drawn inside the page on
   * the layer the card uses, and the card is last in <body>, so it would be
   * painted over one of those. An opening window takes focus, and focus
   * landing anywhere outside the card closes the card.
   */
  describe('when focus lands somewhere else', () => {
    it('closes when a window opens and takes focus, with no press and no Tab', () => {
      const view = render(
        <div>
          <InfoCard label="About Health">Only words in here.</InfoCard>
          <div role="dialog" aria-label="An older pop-up" tabIndex={-1} className="fixed z-50">
            <button type="button">Inside the pop-up</button>
          </div>
        </div>
      );
      fireEvent.click(trigger());
      expect(card()).not.toBeNull();
      // What a window does when it opens: it focuses something inside itself.
      act(() => view.getByRole('button', { name: 'Inside the pop-up' }).focus());
      expect(card()).toBeNull();
      expect(trigger()).toHaveAttribute('aria-expanded', 'false');
      // And focus stays where the window put it: closing the card does not take it back.
      expect(view.getByRole('button', { name: 'Inside the pop-up' })).toHaveFocus();
    });

    it('stays open while focus moves between its button, itself and its own links', () => {
      renderCard();
      fireEvent.click(trigger());
      act(() => trigger().focus());
      expect(card()).not.toBeNull();
      act(() => card().focus());
      expect(card()).not.toBeNull();
      act(() => screen.getByRole('link', { name: 'Open the report' }).focus());
      expect(card()).not.toBeNull();
    });

    it('does not listen while closed', () => {
      renderCard();
      act(() => screen.getByRole('button', { name: 'Elsewhere' }).focus());
      fireEvent.click(trigger());
      // Opening after focus was elsewhere still opens: nothing stale closes it.
      expect(card()).not.toBeNull();
    });
  });

  it('stays open when focus leaves to nowhere: a mouse press on its own text, or another window', () => {
    // In Chrome a press on text that cannot take focus blurs with no
    // relatedTarget. Closing then would make the text impossible to select.
    renderCard();
    fireEvent.click(trigger());
    fireEvent.pointerDown(screen.getByText(/platform reports/));
    fireEvent.blur(card(), { relatedTarget: null });
    expect(card()).not.toBeNull();
  });

  it('stays open while focus moves to a link inside it, and closes when Tab leaves it', () => {
    renderCard();
    fireEvent.click(trigger());
    const link = screen.getByRole('link', { name: 'Open the report' });
    fireEvent.blur(card(), { relatedTarget: link });
    expect(card()).not.toBeNull();
    fireEvent.blur(link, { relatedTarget: screen.getByRole('button', { name: 'Elsewhere' }) });
    expect(card()).toBeNull();
  });

  describe('where the card sits', () => {
    it('takes its top, its left and its height from measurements, as px', () => {
      renderCard();
      fireEvent.click(trigger());
      for (const name of ['--info-card-top', '--info-card-left', '--info-card-room']) {
        expect(card().style.getPropertyValue(name), name).toMatch(/^\d+(\.\d+)?px$/);
      }
      expect(card().className).toContain('top-[var(--info-card-top)]');
    });

    it('is measured from its button as it opens, with no scroll or resize, and again on a reopen', () => {
      // This checks that the measure happens on opening. Checking that it
      // happens before the browser draws is the browser test's job
      // (e2e/admin-authenticated.spec.js): here both kinds of effect have
      // run by the time anything is read.
      renderCard();
      const wrapper = trigger().parentElement;
      wrapper.getBoundingClientRect = () => ({ left: 40, right: 64, top: 276, bottom: 300 });
      fireEvent.click(trigger());
      const first = card().style.getPropertyValue('--info-card-top');
      expect(parseFloat(first)).toBeGreaterThanOrEqual(300);
      expect(parseFloat(first) - 300).toBeLessThanOrEqual(16);

      fireEvent.click(trigger());
      expect(card()).toBeNull();
      wrapper.getBoundingClientRect = () => ({ left: 40, right: 64, top: 96, bottom: 120 });
      fireEvent.click(trigger());
      const second = card().style.getPropertyValue('--info-card-top');
      expect(parseFloat(second)).toBeGreaterThanOrEqual(120);
      expect(parseFloat(second) - 120).toBeLessThanOrEqual(16);
    });

    it('opens over its button, by its bottom edge, when its button is at the foot of the screen', () => {
      renderCard();
      const wrapper = trigger().parentElement;
      const foot = window.innerHeight;
      wrapper.getBoundingClientRect = () => ({
        left: 40,
        right: 64,
        top: foot - 40,
        bottom: foot - 16,
      });
      fireEvent.click(trigger());
      expect(card()).toHaveAttribute('data-side', 'above');
      expect(card().className).toContain('bottom-[var(--info-card-bottom)]');
      expect(card().className).not.toContain('top-[var(--info-card-top)]');
      expect(card().style.getPropertyValue('--info-card-bottom')).toBe('48px');
      // And it is still focused, as on any opening.
      expect(card()).toHaveFocus();

      // Scrolled back up with room below again: it moves under its button.
      wrapper.getBoundingClientRect = () => ({ left: 40, right: 64, top: 96, bottom: 120 });
      fireEvent.scroll(document);
      expect(card()).toHaveAttribute('data-side', 'below');
      expect(card().className).toContain('top-[var(--info-card-top)]');
    });

    it('does not open at all when its button is already off the screen', () => {
      renderCard();
      trigger().parentElement.getBoundingClientRect = () => ({
        left: 40,
        right: 64,
        top: -80,
        bottom: -56,
      });
      fireEvent.click(trigger());
      expect(card()).toBeNull();
      expect(trigger()).toHaveAttribute('aria-expanded', 'false');
    });

    it('is never taller than the room under its top, and scrolls inside itself', () => {
      // A pinned card does not scroll with the page, so anything below the
      // screen's foot could not be read otherwise.
      renderCard();
      fireEvent.click(trigger());
      expect(card().className).toContain('max-h-[var(--info-card-room)]');
      expect(card().className).toMatch(/(^|\s)overflow-y-auto(\s|$)/);
    });

    it('is 320 px wide from the measured left edge from sm up, and spans the screen on a phone', () => {
      renderCard();
      fireEvent.click(trigger());
      expect(card().className).toContain('sm:left-[var(--info-card-left)]');
      expect(card().className).toMatch(/(^|\s)sm:w-80(\s|$)/);
      expect(card().className).toMatch(/(^|\s)max-sm:inset-x-4(\s|$)/);
      // No width or left offset that would apply on a phone too.
      expect(card().className).not.toMatch(/(^|\s)(w-80|left-\[var\(--info-card-left\)\])(\s|$)/);
    });

    it('closes when its button is scrolled off the screen, above or below, rather than sit over the top bar', () => {
      for (const offScreen of [
        { left: 40, right: 64, top: -80, bottom: -56 },
        { left: 40, right: 64, top: window.innerHeight + 10, bottom: window.innerHeight + 34 },
        // Exactly at an edge: touching it, with no pixel showing.
        { left: 40, right: 64, top: -24, bottom: 0 },
        { left: 40, right: 64, top: window.innerHeight, bottom: window.innerHeight + 24 },
      ]) {
        const view = renderCard();
        fireEvent.click(trigger());
        expect(card()).not.toBeNull();
        trigger().parentElement.getBoundingClientRect = () => offScreen;
        fireEvent.scroll(document);
        expect(card()).toBeNull();
        expect(trigger()).toHaveAttribute('aria-expanded', 'false');
        view.unmount();
      }
    });

    it('stays open while any part of its button is still on screen', () => {
      renderCard();
      fireEvent.click(trigger());
      trigger().parentElement.getBoundingClientRect = () => ({
        left: 40,
        right: 64,
        top: -20,
        bottom: 4,
      });
      fireEvent.scroll(document);
      expect(card()).not.toBeNull();
    });

    it('measures again when the page scrolls or the window changes size, and stays open', () => {
      renderCard();
      fireEvent.click(trigger());
      const wrapper = trigger().parentElement;
      wrapper.getBoundingClientRect = () => ({ left: 40, right: 64, top: 276, bottom: 300 });
      fireEvent.scroll(document);
      expect(card().style.getPropertyValue('--info-card-top')).toBe('308px');
      wrapper.getBoundingClientRect = () => ({ left: 40, right: 64, top: 96, bottom: 120 });
      fireEvent(window, new Event('resize'));
      expect(card().style.getPropertyValue('--info-card-top')).toBe('128px');
      expect(card()).not.toBeNull();
    });
  });
});

describe('cardPlacement', () => {
  const phone = { width: 390, height: 800 };
  const tablet = { width: 700, height: 900 };
  // A 24 px button, its bottom edge at `bottom`.
  const box = (left, bottom, width = 24) => ({
    left,
    right: left + width,
    top: bottom - 24,
    bottom,
  });

  it('puts the card just under its button when it fits there', () => {
    const placed = cardPlacement(box(134, 120), phone, 'start', 300);
    expect(placed.side).toBe('below');
    expect(placed.top).toBe(128);
  });

  it('gives a card below the height left under its top, less a gap at the foot', () => {
    // Top at 128 on an 800 px screen: 800 - 128 - 16.
    expect(cardPlacement(box(134, 120), phone).room).toBe(656);
  });

  it('opens over the button when a phone’s row of tabs covers the room under it', () => {
    const phoneScreen = { width: 390, height: 844 };
    expect(cardPlacement(box(560, 584), phoneScreen, 'start', 200).side).toBe('below');
    const covered = cardPlacement(box(560, 584), { ...phoneScreen, covered: 90 }, 'start', 200);
    expect(covered.side).toBe('above');
  });

  it('opens over its button, its bottom edge just above it, when there is no room below but room above', () => {
    // The issue's case: a 1280 by 720 window, the button's bottom at 700.
    // Under it there are 720 - 708 - 16 = -4 px, over it 676 - 8 - 16 = 652.
    const desktop = { width: 1280, height: 720 };
    const placed = cardPlacement(box(400, 700), desktop, 'start', 240);
    expect(placed.side).toBe('above');
    // The card's bottom edge is 8 px over the button's top (676): 720 - 668.
    expect(placed.bottom).toBe(720 - (676 - 8));
    expect(placed.room).toBe(652);
    // So it ends above the button and never covers it.
    expect(desktop.height - placed.bottom).toBeLessThanOrEqual(676);
  });

  it('stays below when the card fits below, even with more room above', () => {
    // 800 high, button's bottom at 500: 276 under it, 452 over it.
    expect(cardPlacement(box(134, 500), phone, 'start', 200).side).toBe('below');
  });

  it('takes the larger side and holds the card to it when neither side has room for the whole card', () => {
    // A 1000 px card on an 800 px screen.
    const low = cardPlacement(box(134, 600), phone, 'start', 1000);
    expect(low.side).toBe('above');
    expect(low.room).toBe(576 - 8 - 16);
    const high = cardPlacement(box(134, 200), phone, 'start', 1000);
    expect(high.side).toBe('below');
    expect(high.room).toBe(800 - 208 - 16);
  });

  it('assumes a short paragraph when the card’s height is not known', () => {
    // 20 px under the button and plenty over it: a card of unknown height goes over.
    expect(cardPlacement(box(134, 780), phone).side).toBe('above');
  });

  it('never gives a negative room or an edge off the screen, however short the screen', () => {
    // A button from 6 to 30 on a 40 px screen: once the gaps are taken there
    // is nothing left under it or over it.
    const placed = cardPlacement(box(10, 30), { width: 390, height: 40 });
    expect(placed.room).toBe(0);
    expect(placed.top).toBeGreaterThanOrEqual(0);
    expect(placed.bottom).toBeGreaterThanOrEqual(0);
  });

  it('starts a card that fits at its button’s left edge', () => {
    expect(cardPlacement(box(100, 100), tablet).left).toBe(100);
  });

  it('ends an end-aligned card that fits at its button’s right edge', () => {
    // The button ends at 624; a 320 px card ending there starts at 304.
    const { left } = cardPlacement(box(600, 100), tablet, 'end');
    expect(left + 320).toBe(624);
  });

  it('ends an end-aligned card at its button’s right edge at the width it is drawn', () => {
    // The portal is drawn at 90%, so the card is 288 px wide there, not 320.
    const { left } = cardPlacement(box(600, 100), tablet, 'end', 100, 288);
    expect(left + 288).toBe(624);
  });

  it('moves a card that would cross the right edge back inside, keeping the gap', () => {
    // Starts at 500, 320 wide: would end at 820 on a 700 px screen.
    const { left } = cardPlacement(box(500, 100), tablet);
    expect(left + 320).toBe(700 - 16);
  });

  it('moves an end-aligned card that would cross the left edge back inside', () => {
    // Ends at the button's right edge, 200: would start at -120.
    expect(cardPlacement(box(176, 100), tablet, 'end').left).toBe(16);
  });

  it('keeps the left gap on a screen narrower than the card, rather than curing the right edge', () => {
    expect(cardPlacement(box(40, 100), { width: 300, height: 800 }).left).toBe(16);
  });
});

describe('isOffScreen', () => {
  const viewport = { width: 1280, height: 900 };
  const box = (top, bottom) => ({ left: 40, right: 64, top, bottom });

  it('is false while any pixel of the box is on screen', () => {
    expect(isOffScreen(box(100, 124), viewport)).toBe(false);
    expect(isOffScreen(box(-23, 1), viewport)).toBe(false);
    expect(isOffScreen(box(899, 923), viewport)).toBe(false);
  });

  it('is true above and below the screen, the exact edges included', () => {
    expect(isOffScreen(box(-80, -56), viewport)).toBe(true);
    expect(isOffScreen(box(-24, 0), viewport)).toBe(true);
    expect(isOffScreen(box(900, 924), viewport)).toBe(true);
    expect(isOffScreen(box(950, 974), viewport)).toBe(true);
  });

  it('is false for a box with no height, which has not been laid out, not scrolled away', () => {
    expect(isOffScreen(box(0, 0), viewport)).toBe(false);
    expect(isOffScreen(box(-50, -50), viewport)).toBe(false);
  });
});
