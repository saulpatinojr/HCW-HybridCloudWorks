import * as React from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';

import { cn } from '@/lib/utils';
import { t } from '@/lib/i18n';

const Dialog = DialogPrimitive.Root;

const DialogTrigger = DialogPrimitive.Trigger;

const DialogPortal = DialogPrimitive.Portal;

const DialogClose = DialogPrimitive.Close;

const DialogOverlay = React.forwardRef(({ className, ...props }, ref) => (
  <DialogPrimitive.Overlay
    ref={ref}
    className={cn(
      'fixed inset-0 z-50 bg-black/80  data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0',
      className
    )}
    {...props}
  />
));
DialogOverlay.displayName = DialogPrimitive.Overlay.displayName;

/**
 * Puts keyboard focus back on the control that opened the dialog (#2064).
 *
 * Radix returns focus to its own `DialogTrigger` when the dialog closes, and
 * nowhere when there is none. Most admin dialogs are opened from state (a
 * button sets `open`), so after Escape focus fell to the page and a keyboard
 * user had to Tab back from the top. This remembers what had focus when the
 * box appeared and, once Radix has finished closing it, focuses that again
 * if focus was left on the page. A dialog with a Trigger keeps Radix's
 * behaviour (focus is already on the Trigger, so nothing is done), a caller
 * that passes its own `onCloseAutoFocus` and calls `preventDefault()` keeps
 * its own choice, and an opener that has since left the page is skipped.
 */
function returnFocusTo(opener) {
  // Radix's own step (focusing its Trigger, if there is one) runs straight
  // after the close handler, so the check waits for it to finish.
  queueMicrotask(() => {
    const active = document.activeElement;
    const leftOnPage = !active || active === document.body;
    if (leftOnPage && opener.isConnected) opener.focus?.();
  });
}

// Drawn first inside the box. Its layout effect runs as the box is added to
// the page and before Radix moves focus into it, so what has focus at that
// moment is the control that opened the dialog. When the effect runs a second
// time (React's development checks do this), focus is already inside the box,
// and the opener found the first time is kept.
function RememberOpener({ openerRef, contentRef }) {
  React.useLayoutEffect(() => {
    const active = document.activeElement;
    if (active && contentRef.current?.contains(active)) return;
    openerRef.current = active && active !== document.body ? active : null;
  }, [openerRef, contentRef]);
  return null;
}

// One ref callback that fills both the dialog's own ref and the caller's.
// A caller's callback ref may return a clean-up function (React 19); it is
// handed back to React, wrapped so that the dialog's own ref is cleared too.
function bothRefs(own, theirs) {
  return (node) => {
    own.current = node;
    if (typeof theirs !== 'function') {
      if (theirs) theirs.current = node;
      return undefined;
    }
    const cleanup = theirs(node);
    if (typeof cleanup !== 'function') return undefined;
    return () => {
      own.current = null;
      cleanup();
    };
  };
}

// On a phone the box keeps a 1rem gutter on each side instead of touching
// both edges of the screen (#2064). A caller's own width class replaces it.
const DialogContent = React.forwardRef(
  ({ className, children, onCloseAutoFocus, ...props }, ref) => {
    const openerRef = React.useRef(null);
    const contentRef = React.useRef(null);
    const setRefs = React.useMemo(() => bothRefs(contentRef, ref), [ref]);
    const handleCloseAutoFocus = (event) => {
      onCloseAutoFocus?.(event);
      const target = openerRef.current;
      if (!event.defaultPrevented && target) returnFocusTo(target);
    };
    return (
      <DialogPortal>
        <DialogOverlay />
        <DialogPrimitive.Content
          ref={setRefs}
          onCloseAutoFocus={handleCloseAutoFocus}
          className={cn(
            'fixed left-[50%] top-[50%] z-50 grid w-[calc(100%-2rem)] max-w-lg rounded-xl translate-x-[-50%] translate-y-[-50%] gap-4 border bg-background p-6 shadow-lg duration-200 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[state=closed]:slide-out-to-left-1/2 data-[state=closed]:slide-out-to-top-[48%] data-[state=open]:slide-in-from-left-1/2 data-[state=open]:slide-in-from-top-[48%]',
            className
          )}
          {...props}
        >
          <RememberOpener openerRef={openerRef} contentRef={contentRef} />
          {children}
          <DialogPrimitive.Close className="touch-target absolute right-2 top-2 inline-flex h-8 w-8 items-center justify-center rounded-md opacity-70 ring-offset-background transition-opacity hover:opacity-100 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:pointer-events-none data-[state=open]:bg-accent data-[state=open]:text-muted-foreground">
            <X className="h-4 w-4" />
            <span className="sr-only">{t('Close')}</span>
          </DialogPrimitive.Close>
        </DialogPrimitive.Content>
      </DialogPortal>
    );
  }
);
DialogContent.displayName = DialogPrimitive.Content.displayName;

const DialogHeader = ({ className, ...props }) => (
  <div className={cn('flex flex-col space-y-2 text-center sm:text-left', className)} {...props} />
);
DialogHeader.displayName = 'DialogHeader';

const DialogFooter = ({ className, ...props }) => (
  <div
    className={cn('flex flex-col-reverse sm:flex-row sm:justify-end sm:space-x-2', className)}
    {...props}
  />
);
DialogFooter.displayName = 'DialogFooter';

// The title keeps clear of the close (X) button in the top right corner, and
// a title that wraps keeps a normal gap between its lines (#2064).
const DialogTitle = React.forwardRef(({ className, ...props }, ref) => (
  <DialogPrimitive.Title
    ref={ref}
    className={cn('pr-8 text-lg font-semibold leading-snug tracking-tight break-words', className)}
    {...props}
  />
));
DialogTitle.displayName = DialogPrimitive.Title.displayName;

const DialogDescription = React.forwardRef(({ className, ...props }, ref) => (
  <DialogPrimitive.Description
    ref={ref}
    className={cn('text-sm text-muted-foreground break-words overflow-wrap-anywhere', className)}
    {...props}
  />
));
DialogDescription.displayName = DialogPrimitive.Description.displayName;

export {
  Dialog,
  DialogPortal,
  DialogOverlay,
  DialogTrigger,
  DialogClose,
  DialogContent,
  DialogHeader,
  DialogFooter,
  DialogTitle,
  DialogDescription,
};
