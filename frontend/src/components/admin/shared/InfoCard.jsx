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
 *   - focus moving to anything outside them, however it got there: by Tab,
 *     or because a window opened and took focus (`focusin` on the document).
 *     That second case is what keeps the card from sitting on top of a
 *     pop-up window opened while it is open. The portal's standard dialogs
 *     are added to <body> after the card and so cover it anyway, but a few
 *     older pop-up windows are drawn inside the page on the same layer, and
 *     the card, being last in <body>, would be painted over those.
 *
 * It does NOT close when focus merely leaves with nowhere to go (a blur with
 * no `relatedTarget`). That is what a mouse press on the card's own text
 * does in Chrome, and what switching to another window does; closing then
 * would make the text impossible to select and the card vanish under the
 * pointer. A press outside is already handled by the press itself.
 *
 * THE CARD IS DRAWN AT THE END OF <body>, ON TOP OF THE PAGE, at every
 * screen size (a React portal). Drawn inside the page, beside its button, it
 * was only as high in the stack as the header it sat in: the search box and
 * the cards further down the page are layered above the header, so they
 * showed through the card and its text could not be read (seen on the live
 * Live pages page, 2026-11-29). A phone had a second fault from the same
 * cause: `position: fixed` is measured from the screen only while nothing
 * above the element has a transform, and something did, so the card sat
 * 117 px below its button. At the end of <body> nothing is above it and
 * nothing on the page is layered over it.
 *
 * ITS LAYER IS THE ONE DIALOGS USE (z-50), not a higher one. What puts it
 * above the page is where it is drawn, not a big number. A dialog opened
 * while a card is open (the command palette on Ctrl+K, say) is added to
 * <body> after the card, and of two things on the same layer the later one
 * is on top, so the dialog covers the card as it should. On a higher layer
 * the card stayed above the palette. Toasts are on a higher layer still.
 *
 * It is still this component's child as far as React is concerned, so focus
 * and key handling are unchanged; the outside-press check looks at the card
 * as well as the button, since the card is not inside the button's wrapper.
 *
 * TAB STILL RUNS BUTTON, CARD, NEXT CONTROL, as if the card sat beside its
 * button. At the end of <body> it does not: left to the browser, Tab from
 * the button would skip the card, and Tab from the card would find nothing
 * after it and leave it open. So while a card is open the Tab key is
 * steered (`steerTab`): forward from the button goes into the card; forward
 * off the card's last stop closes it and carries on from the button, so the
 * browser lands on the control after the button; back from the card's first
 * stop returns to the button and leaves the card open.
 *
 * WHERE IT SITS is measured from the button and from the card's own
 * height when it opens, before the browser draws it, and again when the page
 * scrolls or the window changes size (`cardPlacement`):
 *
 *   - it opens just under the button when the whole card fits there;
 *   - when it does not, it opens just over the button, its bottom edge a
 *     small gap above it, so the button and the label it explains stay in
 *     view. Before this it was pulled up over its own button, which hid the
 *     label it was explaining (#1970);
 *   - when neither side has room for the whole card, it takes the side with
 *     more room and scrolls inside itself (a pinned card does not scroll
 *     with the page), and it is never taller than that room;
 *   - from `sm` up it is 320 px wide, less the portal's 10%, and starts at the button's edge (`align`
 *     says which), moved back inside the screen if it would cross an edge;
 *   - on a phone it spans the screen, less a gap each side.
 *
 * IT CLOSES WHEN ITS BUTTON IS SCROLLED OFF THE SCREEN. Scrolling with the
 * wheel or the keyboard is not a press, so nothing else would close it, and
 * a card with no button in view would be left over the top bar.
 *
 * NOT FOR USE INSIDE A DIALOG AS IT STANDS, and no card sits in one today.
 * The dialog library switches off presses on everything outside the dialog,
 * which includes a card drawn at the end of <body>; it keeps focus inside the
 * dialog, so the card could not hold it; and Escape would close both. A card
 * inside a dialog would have to be drawn inside the dialog's own content.
 */
import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { HelpCircle } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * The card's width from `sm` up (Tailwind's w-80) when it cannot be measured,
 * and the gap kept from the screen's edge. Drawn, it is narrower: the portal
 * is at 90% (`html[data-admin]` in index.css).
 */
const CARD_WIDTH = 320;
const EDGE = 16;
/**
 * How tall a card is taken to be when its height cannot be measured (it has
 * not been drawn yet, say): roughly a short paragraph.
 */
const ASSUMED_HEIGHT = 192;
/** The gap between the button and the card. */
const GAP = 8;
const NO_PLACEMENT = Object.freeze({
  side: 'below',
  top: 0,
  bottom: 0,
  left: EDGE,
  room: ASSUMED_HEIGHT,
});
/**
 * What Tab stops on inside a card. Left out on purpose: anything disabled, a
 * hidden input, and `tabindex="-1"` (which is the card itself).
 */
const TAB_STOPS = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'summary',
  '[contenteditable="true"]',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

/**
 * Focus the first of `elements` that will take it, and return it (or null).
 * A stop can be in the document and still refuse focus (hidden by CSS, say);
 * trying the next one is what keeps the stops after it reachable.
 */
function firstToTakeFocus(elements) {
  const took = (element) => {
    element.focus({ preventScroll: true });
    return document.activeElement === element;
  };
  return elements.find(took) ?? null;
}

/**
 * Where one press of Tab may go while a card is open, or null to leave the
 * key to the browser.
 *
 *   tryThese   the stops in the direction of travel, nearest first
 *   otherwise  where focus goes when none of them takes it
 *   closes     whether that "otherwise" means the card has been left
 */
function tabRoute({ stops, at, button, card, forward }) {
  if (at === button) {
    // Forward goes into the card: its first stop that takes focus, or the
    // card itself. Shift+Tab from the button is the page's own business.
    return forward ? { tryThese: stops, otherwise: card, closes: false } : null;
  }
  if (!card.contains(at)) return null;
  // -1 when focus is on the card itself, which comes before its first stop.
  const index = stops.indexOf(at);
  const tryThese = forward ? stops.slice(index + 1) : stops.slice(0, Math.max(index, 0)).reverse();
  // Off the end, forward: out of the card. Off the start, backward: the button.
  return { tryThese, otherwise: button, closes: forward };
}

/**
 * Keeps Tab in the order button, card, next control while a card is open
 * (see the header). Returns true when the card should close.
 *
 * Every step inside the card is made here, none is left to the browser.
 * Safari on a Mac skips links on Tab unless a setting is switched on, and the
 * card is the last thing in the document, so the browser's own Tab from it
 * would find nothing and leave the page with the card still open.
 */
function steerTab(event, { button, card }) {
  const route = tabRoute({
    stops: [...card.querySelectorAll(TAB_STOPS)],
    at: document.activeElement,
    button,
    card,
    forward: !event.shiftKey,
  });
  if (!route) return false;
  const landed = firstToTakeFocus(route.tryThese);
  if (!landed) route.otherwise.focus({ preventScroll: true });
  // Leaving the card forward is the one step NOT stopped: with focus back on
  // the button, the browser's own Tab moves to whatever follows the button.
  const leaving = !landed && route.closes;
  if (!leaving) event.preventDefault();
  return leaving;
}

/** Where a card `cardWidth` wide that wants to start at `wanted` can start, to stay EDGE inside a screen `width` wide. */
function insideScreen(wanted, width, cardWidth) {
  const furthestRight = width - EDGE - cardWidth;
  // The left gap wins on a screen narrower than the card.
  return Math.max(EDGE, Math.min(wanted, furthestRight));
}

/** How much of the screen's foot a phone's row of tabs covers (AdminLayout.jsx), in px. */
function coveredByTabs() {
  const menu = document.querySelector('.site-nav')?.getBoundingClientRect();
  // The same menu is a bar down the side of a wide screen, and covers nothing.
  return menu?.width > menu?.height ? Math.max(0, window.innerHeight - menu.top) : 0;
}

/**
 * Where an open card goes, from where its button's wrapper is on screen and
 * how tall the card wants to be and how wide it is (`cardHeight` and
 * `cardWidth`, in px; ASSUMED_HEIGHT and CARD_WIDTH when not known).
 * Distances are in px.
 *
 * `side`: 'below' the button when the whole card fits under it; otherwise
 * 'above' when it fits over it; otherwise whichever side has more room
 * (below on a tie). The card never covers its own button.
 * `top`: for a card below, the distance from the screen's top to the card's
 * top edge, just under the wrapper.
 * `bottom`: for a card above, the distance from the screen's foot to the
 * card's bottom edge, just over the wrapper. Pinning the bottom edge, not the
 * top, keeps the card against its button even if its text reflows.
 * `left`: for the `sm`-and-up card: the wrapper's left edge (or, for
 * `align="end"`, wherever makes the card end at the wrapper's right edge),
 * moved to stay EDGE inside the screen.
 * `room`: the most height the card may take on its side, less the gap kept
 * from the screen's edge. Measured from the window's own height, not a CSS
 * viewport unit: the two can differ (a phone's toolbar, an emulator), and the
 * measured one is what is actually on screen. `viewport.covered` is how much
 * of the foot is under a phone's row of tabs, which is no room for a card.
 */
export function cardPlacement(
  box,
  viewport,
  align = 'start',
  cardHeight = ASSUMED_HEIGHT,
  cardWidth = CARD_WIDTH
) {
  const top = Math.max(0, box.bottom + GAP);
  const bottom = Math.max(0, viewport.height - box.top + GAP);
  const roomBelow = Math.max(0, viewport.height - (viewport.covered ?? 0) - top - EDGE);
  const roomAbove = Math.max(0, box.top - GAP - EDGE);
  const fitsBelow = roomBelow >= cardHeight;
  const fitsAbove = roomAbove >= cardHeight;
  const side = fitsBelow || (!fitsAbove && roomBelow >= roomAbove) ? 'below' : 'above';
  const wanted = align === 'end' ? box.right - cardWidth : box.left;
  return {
    side,
    top,
    bottom,
    left: insideScreen(wanted, viewport.width, cardWidth),
    room: side === 'below' ? roomBelow : roomAbove,
  };
}

/**
 * The height the card's content wants, border included, whatever height it
 * is held to now: `scrollHeight` counts what is scrolled out of sight. A card
 * that measures nothing has not been laid out, so a short paragraph is
 * assumed rather than "fits anywhere".
 */
function naturalHeight(card) {
  const measured = card ? card.scrollHeight + (card.offsetHeight - card.clientHeight) : 0;
  return measured > 0 ? measured : ASSUMED_HEIGHT;
}

/**
 * Whether none of the button's wrapper is on screen, top to bottom. "None"
 * includes the exact edges: a box whose bottom is at 0, or whose top is at
 * the screen's height, has no pixel showing. A box with no height has not
 * been laid out (or cannot be measured), which is not the same as scrolled
 * away, so it does not count.
 */
export function isOffScreen(box, viewport) {
  const height = box.bottom - box.top;
  return height > 0 && (box.bottom <= 0 || box.top >= viewport.height);
}

/**
 * Everything an open card listens for, and where it sits. While `open`:
 * a press outside the wrapper and the card closes it, Escape closes it and
 * returns focus to the button, and its placement is measured now and again
 * on scroll and resize. Nothing is listened for while it is closed, so a
 * page with many cards carries no listeners for them.
 */
function useOpenCard({ open, close, align, rootRef, cardRef, buttonRef }) {
  const [placement, setPlacement] = useState(NO_PLACEMENT);

  // Measure where the button is and put the card under it, or over it.
  const place = () => {
    const box = rootRef.current?.getBoundingClientRect();
    if (!box) return;
    const viewport = {
      width: window.innerWidth,
      height: window.innerHeight,
      covered: coveredByTabs(),
    };
    // The button has been scrolled off the screen: a card left behind would
    // sit over the top bar, explaining something no longer in view.
    if (isOffScreen(box, viewport)) close();
    else {
      const card = cardRef.current;
      setPlacement(
        cardPlacement(box, viewport, align, naturalHeight(card), card?.offsetWidth || CARD_WIDTH)
      );
    }
  };

  // The first measure is a layout effect: what it works out is applied
  // before the browser draws. As an ordinary effect, the place it worked out
  // was applied a moment later, and the browser could draw the card in
  // between: at the top of the screen (or where it last was), then under its
  // button.
  useLayoutEffect(() => {
    if (open) place();
    // `place` reads refs and `align`; see the note on the effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, align]);

  useEffect(() => {
    if (!open) return undefined;
    // Inside means the button's wrapper or the card, which is drawn at the
    // end of <body>, outside the wrapper.
    const inside = (node) =>
      Boolean(rootRef.current?.contains(node) || cardRef.current?.contains(node));
    const onPointerDown = (event) => {
      if (!inside(event.target)) close();
    };
    // Focus has landed somewhere else: a control Tab reached, or a window
    // that opened and took focus (see the header).
    const onFocusIn = (event) => {
      if (!inside(event.target)) close();
    };
    const onKeyDown = (event) => {
      const button = buttonRef.current;
      const card = cardRef.current;
      if (event.key === 'Escape') {
        close();
        button?.focus();
      } else if (event.key === 'Tab' && button && card && steerTab(event, { button, card })) {
        close();
      }
    };
    // Into the card, so it can be read and left by keyboard (see the header).
    // Without scrolling: the card is already where the eye is.
    cardRef.current?.focus({ preventScroll: true });
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('keydown', onKeyDown);
    // Capture: the admin column scrolls inside the shell, and scroll does not bubble.
    document.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
    };
    // The refs never change. `close` is made again on every render, but it
    // only calls a state setter, so an older copy does the same thing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, align]);

  return placement;
}

/** The card itself: named after its button, focusable by script and by a press, never by Tab. */
function Card({ cardRef, id, label, placement, onBlur, children }) {
  return (
    <div
      ref={cardRef}
      id={id}
      role="group"
      aria-label={label}
      data-info-card=""
      data-side={placement.side}
      // Focusable, but not a Tab stop. Opening focuses it (see the header),
      // and a press on its text gives focus to it, not to the page behind.
      tabIndex={-1}
      // React sends a blur inside the portal up to the wrapper, but not when
      // the card itself loses focus from the end of <body>, so it listens too.
      onBlur={onBlur}
      style={{
        '--info-card-top': `${placement.top}px`,
        '--info-card-bottom': `${placement.bottom}px`,
        '--info-card-left': `${placement.left}px`,
        '--info-card-room': `${placement.room}px`,
      }}
      className={cn(
        // Pinned to the screen, on the layer dialogs use (see the header).
        'fixed z-50 max-h-[var(--info-card-room)] overflow-y-auto',
        // Under its button by its top edge, or over it by its bottom edge.
        placement.side === 'above'
          ? 'bottom-[var(--info-card-bottom)]'
          : 'top-[var(--info-card-top)]',
        'rounded-xl border border-border bg-popover p-4 md:p-6 text-left text-sm font-normal leading-relaxed tracking-normal text-popover-foreground normal-case shadow-lg outline-none',
        // A phone: the screen's width, less a gap each side.
        'max-sm:inset-x-4',
        // From `sm` up: one width, from the measured left edge.
        'sm:left-[var(--info-card-left)] sm:w-80'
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
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  const buttonRef = useRef(null);
  const cardRef = useRef(null);
  const cardId = useId();
  const close = () => setOpen(false);
  const placement = useOpenCard({ open, close, align, rootRef, cardRef, buttonRef });

  // Tabbing out of the button and the card closes it. Moving between the two
  // does not, and neither does a blur to nowhere (see the header).
  const onBlur = (event) => {
    const next = event.relatedTarget;
    const stays = !next || rootRef.current?.contains(next) || cardRef.current?.contains(next);
    if (!stays) close();
  };

  return (
    <div ref={rootRef} className="relative inline-flex" onBlur={onBlur}>
      <button
        ref={buttonRef}
        type="button"
        aria-label={label}
        aria-expanded={open}
        aria-controls={open ? cardId : undefined}
        onClick={() => setOpen((value) => !value)}
        className={cn(
          'inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none',
          open && 'bg-muted text-foreground',
          className
        )}
      >
        <HelpCircle className="h-4 w-4" aria-hidden="true" />
      </button>
      {open &&
        createPortal(
          <Card cardRef={cardRef} id={cardId} label={label} placement={placement} onBlur={onBlur}>
            {children}
          </Card>,
          document.body
        )}
    </div>
  );
}
