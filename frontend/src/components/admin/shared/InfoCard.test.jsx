import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import InfoCard, { cardPlacement } from './InfoCard';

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

  it('stays open when focus leaves to nowhere: a mouse press on its own text, or another window', () => {
    // In Chrome a press on text that cannot take focus blurs the button with
    // no relatedTarget. Closing then would make the text impossible to select.
    renderCard();
    fireEvent.click(trigger());
    fireEvent.pointerDown(screen.getByText(/platform reports/));
    fireEvent.blur(trigger(), { relatedTarget: null });
    expect(card()).not.toBeNull();
  });

  it('takes focus itself on a press, so a press on its text does not hand focus to the page behind', () => {
    // The page's <main> is focusable (tabindex -1); a press on plain text
    // focuses the nearest focusable ancestor. That must be the card.
    renderCard();
    fireEvent.click(trigger());
    expect(card()).toHaveAttribute('tabindex', '-1');
    fireEvent.blur(trigger(), { relatedTarget: card() });
    expect(card()).not.toBeNull();
  });

  it('stays open while focus moves from the button into the card, and closes when Tab leaves both', () => {
    renderCard();
    fireEvent.click(trigger());
    const link = screen.getByRole('link', { name: 'Open the report' });
    fireEvent.blur(trigger(), { relatedTarget: link });
    expect(card()).not.toBeNull();
    fireEvent.blur(link, { relatedTarget: screen.getByRole('button', { name: 'Elsewhere' }) });
    expect(card()).toBeNull();
  });

  describe('where the card sits', () => {
    it('hangs under the button from sm up, on the start edge unless asked for the end', () => {
      renderCard();
      fireEvent.click(trigger());
      expect(card().className).toMatch(/(^|\s)sm:absolute(\s|$)/);
      expect(card().className).toMatch(/(^|\s)sm:left-0(\s|$)/);
      expect(card().className).not.toMatch(/(^|\s)sm:right-0(\s|$)/);
    });

    it('lines up with the end of the button when asked', () => {
      renderCard({ align: 'end' });
      fireEvent.click(trigger());
      expect(card().className).toMatch(/(^|\s)sm:right-0(\s|$)/);
      expect(card().className).not.toMatch(/(^|\s)sm:left-0(\s|$)/);
    });

    it('is pinned to the screen’s sides on a phone, never positioned from the button', () => {
      // A real browser checks the result (e2e/admin-authenticated.spec.js);
      // this holds the classes that produce it.
      renderCard({ align: 'end' });
      fireEvent.click(trigger());
      expect(card().className).toMatch(/(^|\s)max-sm:fixed(\s|$)/);
      expect(card().className).toMatch(/(^|\s)max-sm:inset-x-4(\s|$)/);
      // Its top is the button's bottom edge, measured when it opens.
      expect(card().className).toContain('max-sm:top-[var(--info-card-top)]');
      // Never taller than the room under its top, and it scrolls inside itself:
      // a fixed card is not part of the page's own scrolling.
      expect(card().className).toContain('max-sm:max-h-[var(--info-card-room)]');
      expect(card().style.getPropertyValue('--info-card-room')).toMatch(/^\d+(\.\d+)?px$/);
      expect(card().className).toMatch(/(^|\s)max-sm:overflow-y-auto(\s|$)/);
      expect(card().style.getPropertyValue('--info-card-top')).toMatch(/^\d+(\.\d+)?px$/);
      // No unprefixed offset or width that would apply on a phone too.
      expect(card().className).not.toMatch(/(^|\s)(left-0|right-0|absolute|w-80)(\s|$)/);
    });
  });
});

/**
 * On a phone the card is drawn at the end of <body>, so that nothing above it
 * can shift where "pinned to the screen" is measured from. Everything a
 * person does with it must work the same from there.
 */
describe('InfoCard on a phone-width screen', () => {
  const asPhone = () =>
    vi.stubGlobal('matchMedia', (query) => ({
      matches: query.includes('max-width'),
      media: query,
    }));

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('draws the card at the end of <body>, outside the button’s wrapper', () => {
    asPhone();
    renderCard();
    fireEvent.click(trigger());
    expect(card().parentElement).toBe(document.body);
    // Drawn there from the first moment, so the focus it is given on opening stays.
    expect(card()).toHaveFocus();
    expect(trigger().parentElement.contains(card())).toBe(false);
    expect(trigger()).toHaveAttribute('aria-controls', card().id);
  });

  it('draws it inside the wrapper where the screen is wide, or the browser cannot say', () => {
    renderCard();
    fireEvent.click(trigger());
    expect(trigger().parentElement.contains(card())).toBe(true);
  });

  it('stays open on a press inside it and closes on a press outside, from <body> too', () => {
    asPhone();
    renderCard();
    fireEvent.click(trigger());
    fireEvent.pointerDown(screen.getByText(/platform reports/));
    expect(card()).not.toBeNull();
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Elsewhere' }));
    expect(card()).toBeNull();
  });

  it('stays open while focus moves into it, and closes when Tab leaves it', () => {
    asPhone();
    renderCard();
    fireEvent.click(trigger());
    const link = screen.getByRole('link', { name: 'Open the report' });
    fireEvent.blur(trigger(), { relatedTarget: link });
    expect(card()).not.toBeNull();
    fireEvent.blur(trigger(), { relatedTarget: card() });
    expect(card()).not.toBeNull();
    fireEvent.blur(link, { relatedTarget: screen.getByRole('button', { name: 'Elsewhere' }) });
    expect(card()).toBeNull();
  });

  it('closes on Escape and leaves nothing behind in <body>', () => {
    asPhone();
    renderCard();
    fireEvent.click(trigger());
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(card()).toBeNull();
    expect(trigger()).toHaveFocus();
  });

  describe('when the screen is turned while a card is open', () => {
    /** A screen whose width the test can change, then announce with a resize. */
    function screenOf(initiallyPhone) {
      const state = { phone: initiallyPhone };
      vi.stubGlobal('matchMedia', (query) => ({
        matches: query.includes('max-width') && state.phone,
        media: query,
      }));
      return {
        turnTo(phone) {
          state.phone = phone;
          fireEvent(window, new Event('resize'));
        },
      };
    }

    it('closes a card opened on a phone when the width crosses to tablet, rather than leave it adrift in <body>', () => {
      const display = screenOf(true);
      renderCard();
      fireEvent.click(trigger());
      expect(card().parentElement).toBe(document.body);
      display.turnTo(false);
      expect(card()).toBeNull();
      expect(trigger()).toHaveAttribute('aria-expanded', 'false');
      // One press reopens it, drawn for the width it now has.
      fireEvent.click(trigger());
      expect(trigger().parentElement.contains(card())).toBe(true);
    });

    it('closes a card opened on a tablet when the width crosses to phone', () => {
      const display = screenOf(false);
      renderCard();
      fireEvent.click(trigger());
      expect(trigger().parentElement.contains(card())).toBe(true);
      display.turnTo(true);
      expect(card()).toBeNull();
      fireEvent.click(trigger());
      expect(card().parentElement).toBe(document.body);
    });

    it('stays open through a resize that stays on the same side of the line', () => {
      const display = screenOf(true);
      renderCard();
      fireEvent.click(trigger());
      display.turnTo(true);
      expect(card()).not.toBeNull();
      expect(card().parentElement).toBe(document.body);
    });
  });

  it('takes its card out of <body> when the component goes', () => {
    asPhone();
    const view = renderCard();
    fireEvent.click(trigger());
    view.unmount();
    expect(card()).toBeNull();
  });
});

describe('cardPlacement', () => {
  const phone = { width: 390, height: 800 };
  const tablet = { width: 700, height: 900 };
  const box = (left, bottom, width = 24) => ({ left, right: left + width, bottom });

  it('puts a phone card under its button', () => {
    expect(cardPlacement(box(134, 120), phone).top).toBe(120);
  });

  it('keeps room to read when the button is at the foot of the screen', () => {
    // 800 high, button's bottom at 780: under it there would be 20 px.
    const { top } = cardPlacement(box(134, 780), phone);
    expect(top).toBe(800 - 192);
    expect(phone.height - top).toBeGreaterThanOrEqual(192);
  });

  it('gives a phone card the height left under its top, less a gap at the foot', () => {
    // Top at 120 on an 800 px screen: 800 - 120 - 16.
    expect(cardPlacement(box(134, 120), phone).room).toBe(664);
    // Button at the foot: the top is pulled up, so the room is never tiny.
    expect(cardPlacement(box(134, 780), phone).room).toBe(192 - 16);
    // And never negative on a screen too short for anything.
    expect(cardPlacement(box(10, 50), { width: 390, height: 10 }).room).toBe(0);
  });

  it('never puts the top above the screen, however short the screen', () => {
    expect(cardPlacement(box(10, 50), { width: 390, height: 120 }).top).toBe(0);
  });

  it('leaves a card that fits where it is', () => {
    expect(cardPlacement(box(100, 100), tablet).shift).toBe(0);
    expect(cardPlacement(box(600, 100), tablet, 'end').shift).toBe(0);
  });

  it('slides a card that would cross the right edge back inside, by the overhang', () => {
    // Starts at 500, 320 wide: ends at 820 on a 700 px screen. 16 px gap kept.
    const { shift } = cardPlacement(box(500, 100), tablet);
    expect(shift).toBe(-(820 - (700 - 16)));
    expect(500 + shift + 320).toBe(700 - 16);
  });

  it('slides an end-aligned card that would cross the left edge back inside', () => {
    // Ends at the button's right edge, 200: starts at -120.
    const { shift } = cardPlacement(box(176, 100), tablet, 'end');
    expect(200 - 320 + shift).toBe(16);
  });

  it('keeps the left gap on a screen narrower than the card, rather than curing the right edge', () => {
    const { shift } = cardPlacement(box(40, 100), { width: 300, height: 800 });
    expect(40 + shift).toBe(16);
  });
});
