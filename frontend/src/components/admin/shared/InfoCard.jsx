/**
 * InfoCard: a small question-mark button that opens a card of explanation.
 *
 *   Health (?)            <- the button, beside what it explains
 *     ┌──────────────────────────────┐
 *     │ What the platform reports…   │   <- the card, opened on demand
 *     └──────────────────────────────┘
 *
 * The admin design system (docs/standards/admin-design-system.md) keeps
 * explanations off the page surface: a Page shows its labels, figures and
 * actions, and the sentence that explains them is one press away, here. So a
 * hint line under a heading becomes one of these beside the heading.
 *
 * A disclosure, not a tooltip: it opens on a press (so it works on touch and
 * by keyboard), stays open while it is read, and can hold links. The button
 * says whether the card is open (`aria-expanded`) and which element it
 * controls. It closes on:
 *
 *   - a second press of the button;
 *   - Escape, with focus returned to the button. The key is listened for on
 *     the document, because Safari and Firefox on a Mac do not focus a button
 *     that is clicked, so the key press would never reach the button;
 *   - a press outside the button and the card;
 *   - focus moving, by Tab, to something outside them.
 *
 * It does NOT close when focus merely leaves with nowhere to go (a blur with
 * no `relatedTarget`). That is what a mouse press on the card's own text
 * does in Chrome, and what switching to another window does; closing then
 * would make the text impossible to select and the card vanish under the
 * pointer. A press outside is already handled by the press itself.
 *
 * WHERE THE CARD SITS. From `sm` up it hangs under the button, lined up with
 * the edge `align` names. On a phone it is pinned to the screen's sides
 * instead: a 320 px card that started at a button halfway across a 390 px
 * screen would run off the right edge and make the page scroll sideways.
 * Pinned means `position: fixed`, which takes it out of the page's flow, so
 * its top is measured from the button (`--info-card-top`) and measured again
 * when the page scrolls or the screen turns, so it stays under its button.
 *
 * Inside a dialog, Escape closes the dialog as well: the dialog library
 * listens for the key before React does, and this card does not try to stop
 * it. No card sits inside a dialog today.
 */
import React, { useEffect, useId, useRef, useState } from 'react';
import { HelpCircle } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * @param {object} props
 * @param {string} props.label the button's accessible name, e.g. "About Health"
 * @param {React.ReactNode} props.children what the card says
 * @param {'start' | 'end'} [props.align] which edge of the button the card lines up with, from `sm` up
 * @param {string} [props.className] extra classes for the button
 */
export default function InfoCard({ label, children, align = 'start', className }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  const buttonRef = useRef(null);
  const cardId = useId();
  // The button's bottom edge on screen, for the phone layout (see the header).
  const [top, setTop] = useState(0);

  // Listening only while open keeps a page with many of these from carrying
  // two document listeners each.
  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event) => {
      if (!rootRef.current?.contains(event.target)) setOpen(false);
    };
    const onKeyDown = (event) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      buttonRef.current?.focus();
    };
    const place = () => setTop(buttonRef.current?.getBoundingClientRect().bottom ?? 0);
    place();
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    // Capture: the admin column scrolls inside the shell, and scroll does not bubble.
    document.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
    };
  }, [open]);

  // Tabbing out of the button and the card closes it; moving between the two
  // does not, and neither does a blur to nowhere (see the header).
  const onBlur = (event) => {
    const next = event.relatedTarget;
    if (next && !rootRef.current?.contains(next)) setOpen(false);
  };

  const toggle = () => {
    // Focus the button even where the browser does not on a click, so Tab
    // from here goes into the card and Escape has somewhere to return to.
    buttonRef.current?.focus();
    setOpen((value) => !value);
  };

  return (
    <div ref={rootRef} className="relative inline-flex" onBlur={onBlur}>
      <button
        ref={buttonRef}
        type="button"
        aria-label={label}
        aria-expanded={open}
        aria-controls={open ? cardId : undefined}
        onClick={toggle}
        className={cn(
          'inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none',
          open && 'bg-muted text-foreground',
          className
        )}
      >
        <HelpCircle className="h-4 w-4" aria-hidden="true" />
      </button>
      {open && (
        <div
          id={cardId}
          data-info-card=""
          // Focusable by a press, not by Tab. A press on text that cannot take
          // focus gives focus to the nearest ancestor that can, and the page's
          // <main> can (tabindex -1): without this the press would move focus
          // out of the card and close it. Seen in a real browser on a phone.
          tabIndex={-1}
          style={{ '--info-card-top': `${top}px` }}
          className={cn(
            'z-50 mt-2 rounded-xl border outline-none border-border bg-popover p-4 text-left text-sm font-normal leading-relaxed tracking-normal text-popover-foreground normal-case shadow-lg',
            // A phone: pinned to the screen's sides, under the button.
            'max-sm:fixed max-sm:inset-x-4 max-sm:top-[var(--info-card-top)]',
            // From `sm` up: under the button, 320 px wide.
            'sm:absolute sm:top-full sm:w-80',
            align === 'end' ? 'sm:right-0' : 'sm:left-0'
          )}
        >
          {children}
        </div>
      )}
    </div>
  );
}
