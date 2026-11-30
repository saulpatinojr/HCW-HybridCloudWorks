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
 * controls.
 *
 * OPENING MOVES FOCUS INTO THE CARD. Most cards hold only text, so there is
 * nothing in them for Tab to stop on: with focus left on the button, the
 * next Tab went to the control after it, and the card closed before a
 * keyboard or screen-reader user had reached the explanation. With focus on
 * the card, a screen reader reads it (it is named after its button), Escape
 * goes back to the button, and Tab moves on and closes it, having been read.
 *
 * It closes on:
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
 * A fixed card is not part of the page's scrolling either, so on a phone it
 * is never taller than the room under its top and scrolls inside itself; and
 * its top is kept far enough up that there is always room to read
 * (`MIN_ROOM`), even when the button is at the foot of the screen.
 *
 * ON A PHONE THE CARD IS DRAWN AT THE END OF <body> (a portal), not inside
 * the page. `position: fixed` is measured from the screen only while no
 * element above it has a transform or a filter; one does here, and the card
 * sat 117 px lower than its button in a real browser, running off the foot
 * of the screen. At the end of <body> nothing is above it. It is still this
 * component's child as far as React is concerned, so focus and key handling
 * are unchanged; the outside-press check looks at the card as well as the
 * button, since the card is no longer inside the button's wrapper.
 *
 * TURNING THE SCREEN ACROSS THAT WIDTH CLOSES THE CARD. Where it is drawn
 * (inside the page, or at the end of <body>) is decided when it opens. If a
 * phone is turned and the width crosses the `sm` line while the card is
 * open, the two layouts would no longer agree and the card would jump away
 * from its button. Closing it is the plain answer: one press reopens it in
 * the right place. A resize that stays on the same side only re-measures.
 *
 * From `sm` up the card is 320 px wide. If that would cross the screen's
 * edge (a button far to the right on a tablet), the card is slid back by the
 * overhang (`--info-card-shift`), measured the same way.
 *
 * Inside a dialog, Escape closes the dialog as well: the dialog library
 * listens for the key before React does, and this card does not try to stop
 * it. No card sits inside a dialog today.
 */
import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { HelpCircle } from 'lucide-react';
import { cn } from '@/lib/utils';

/** The card's width from `sm` up (Tailwind's w-80), and the gap kept from the screen's edge. */
const CARD_WIDTH = 320;
const EDGE = 16;
/** The least height a phone's card is given, so its text can always be read. */
const MIN_ROOM = 192;
/** Below Tailwind's `sm` (40rem): the same line the `max-sm:` classes are drawn at. */
const PHONE_QUERY = '(max-width: 39.99rem)';
const NO_PLACEMENT = Object.freeze({ top: 0, shift: 0, room: 0 });

/** Whether the screen is phone-width right now. False where the browser cannot say. */
function isPhoneWidth() {
  return typeof window.matchMedia === 'function' && window.matchMedia(PHONE_QUERY).matches;
}

/** How far to slide a card whose left edge is at `left` so it stays EDGE inside a screen `width` wide. */
function sideShift(left, width) {
  if (left < EDGE) return EDGE - left;
  const overRight = left + CARD_WIDTH - (width - EDGE);
  return overRight > 0 ? -Math.min(overRight, left - EDGE) : 0;
}

/**
 * Where an open card goes, from where its button's wrapper is on screen.
 *
 * `top`: the phone layout's top edge: the wrapper's bottom, but never so low
 * that less than MIN_ROOM is left under it.
 * `shift`: how far to slide the `sm`-and-up card sideways so that it stays
 * EDGE inside the screen: negative moves it left, positive right, 0 leaves it.
 * `room`: the height left for the phone's card under that top, less the gap
 * kept from the screen's foot. Measured from the window's own height, not a
 * CSS viewport unit: the two can differ (a phone's toolbar, an emulator), and
 * the measured one is what is actually on screen.
 */
export function cardPlacement(box, viewport, align = 'start') {
  const top = Math.max(0, Math.min(box.bottom, viewport.height - MIN_ROOM));
  const left = align === 'end' ? box.right - CARD_WIDTH : box.left;
  return {
    top,
    shift: sideShift(left, viewport.width),
    room: Math.max(0, viewport.height - top - EDGE),
  };
}

/**
 * Everything an open card listens for, and where it sits. While `open`:
 * a press outside the wrapper and the card closes it, Escape closes it and
 * returns focus to the button, and its placement is measured now and again
 * on scroll and resize. Nothing is listened for while it is closed, so a
 * page with many cards carries no listeners for them.
 */
function useOpenCard({ open, phone, close, align, rootRef, cardRef, buttonRef }) {
  const [placement, setPlacement] = useState(NO_PLACEMENT);

  useEffect(() => {
    if (!open) return undefined;
    // Inside means the button's wrapper or the card: on a phone the card is
    // drawn at the end of <body>, outside the wrapper.
    const inside = (node) =>
      Boolean(rootRef.current?.contains(node) || cardRef.current?.contains(node));
    const onPointerDown = (event) => {
      if (!inside(event.target)) close();
    };
    const onKeyDown = (event) => {
      if (event.key !== 'Escape') return;
      close();
      buttonRef.current?.focus();
    };
    const place = () => {
      const box = rootRef.current?.getBoundingClientRect();
      if (box) {
        const viewport = { width: window.innerWidth, height: window.innerHeight };
        setPlacement(cardPlacement(box, viewport, align));
      }
    };
    // The width crossed the phone line since the card opened (a phone turned
    // sideways): it is drawn for the other layout, so it closes (see the header).
    const onResize = () => {
      if (isPhoneWidth() === phone) place();
      else close();
    };
    place();
    // Into the card, so it can be read and left by keyboard (see the header).
    // Without scrolling: the card is already where the eye is.
    cardRef.current?.focus({ preventScroll: true });
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    // Capture: the admin column scrolls inside the shell, and scroll does not bubble.
    document.addEventListener('scroll', place, true);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', onResize);
    };
    // The refs and `close` are stable for the life of the component.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, phone, align]);

  return placement;
}

/** The card itself: named after its button, focusable by script and by a press, never by Tab. */
function Card({ cardRef, id, label, placement, align, onBlur, children }) {
  return (
    <div
      ref={cardRef}
      id={id}
      role="group"
      aria-label={label}
      data-info-card=""
      // Focusable, but not a Tab stop. Opening focuses it (see the header).
      // And a press on text that cannot take focus gives focus to the nearest
      // ancestor that can; the page's <main> can (tabindex -1), so without
      // this the press would move focus out of the card and close it. Seen
      // in a real browser on a phone.
      tabIndex={-1}
      // React sends a blur inside the portal up to the wrapper, but not when
      // the card itself loses focus from the end of <body>, so it listens too.
      onBlur={onBlur}
      style={{
        '--info-card-top': `${placement.top}px`,
        '--info-card-shift': `${placement.shift}px`,
        '--info-card-room': `${placement.room}px`,
      }}
      className={cn(
        'z-50 mt-2 rounded-xl border border-border bg-popover p-4 text-left text-sm font-normal leading-relaxed tracking-normal text-popover-foreground normal-case shadow-lg outline-none',
        // A phone: pinned to the screen's sides, under the button, no
        // taller than the room beneath its top, scrolling inside itself.
        'max-sm:fixed max-sm:inset-x-4 max-sm:top-[var(--info-card-top)]',
        'max-sm:max-h-[var(--info-card-room)] max-sm:overflow-y-auto',
        // From `sm` up: under the button, 320 px wide, slid back inside the screen.
        'sm:absolute sm:top-full sm:w-80 sm:translate-x-[var(--info-card-shift)]',
        align === 'end' ? 'sm:right-0' : 'sm:left-0'
      )}
    >
      {children}
    </div>
  );
}

/**
 * @param {object} props
 * @param {string} props.label the button's accessible name, e.g. "About Health"
 * @param {React.ReactNode} props.children what the card says
 * @param {'start' | 'end'} [props.align] which edge of the button the card lines up with, from `sm` up
 * @param {string} [props.className] extra classes for the button
 */
export default function InfoCard({ label, children, align = 'start', className }) {
  // `phone` is decided at the press that opens the card, not after: the card
  // must be drawn in its final place the first time, or moving it to the end
  // of <body> a moment later would drop the focus it was just given.
  const [state, setState] = useState({ open: false, phone: false });
  const rootRef = useRef(null);
  const buttonRef = useRef(null);
  const cardRef = useRef(null);
  const cardId = useId();
  const { open, phone } = state;
  const close = () => setState((current) => ({ ...current, open: false }));
  const placement = useOpenCard({ open, phone, close, align, rootRef, cardRef, buttonRef });

  // Tabbing out of the button and the card closes it. Moving between the two
  // does not, and neither does a blur to nowhere (see the header).
  const onBlur = (event) => {
    const next = event.relatedTarget;
    const stays = !next || rootRef.current?.contains(next) || cardRef.current?.contains(next);
    if (!stays) close();
  };

  const toggle = () =>
    setState((current) => ({ open: !current.open, phone: !current.open && isPhoneWidth() }));

  const card = open && (
    <Card
      cardRef={cardRef}
      id={cardId}
      label={label}
      placement={placement}
      align={align}
      onBlur={onBlur}
    >
      {children}
    </Card>
  );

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
      {card && phone ? createPortal(card, document.body) : card}
    </div>
  );
}
