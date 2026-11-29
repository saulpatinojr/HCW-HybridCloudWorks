import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import InfoCard from './InfoCard';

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

  it('focuses its button when pressed, for the browsers that do not on a click', () => {
    renderCard();
    expect(trigger()).not.toHaveFocus();
    fireEvent.click(trigger());
    expect(trigger()).toHaveFocus();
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

    it('closes it when focus is nowhere in particular, as after a mouse press in Safari', () => {
      renderCard();
      fireEvent.click(trigger());
      trigger().blur();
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
      expect(card().style.getPropertyValue('--info-card-top')).toMatch(/^\d+(\.\d+)?px$/);
      // No unprefixed offset or width that would apply on a phone too.
      expect(card().className).not.toMatch(/(^|\s)(left-0|right-0|absolute|w-80)(\s|$)/);
    });
  });
});
