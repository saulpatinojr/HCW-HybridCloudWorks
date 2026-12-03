import React from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';

/**
 * ConfirmModal — accessible alternative to the browser's confirm dialog for
 * destructive actions. Confirmations are state (ADR 0033 §2): the page holds
 * what is pending and renders this with it.
 *
 * Usage:
 *   const [confirmOpen, setConfirmOpen] = useState(false);
 *   <ConfirmModal
 *     open={confirmOpen}
 *     title="Delete item?"
 *     description="This cannot be undone."
 *     confirmLabel="Delete"
 *     onConfirm={() => { setConfirmOpen(false); doDelete(); }}
 *     onCancel={() => setConfirmOpen(false)}
 *   />
 *
 * Pass `preview` to render an arbitrary node (e.g. a list of items being
 * affected) between the description and the action buttons. Use it for
 * bulk destructive actions so the user can verify scope before confirming.
 *
 * Pass `busy` while the confirmed action's request is in flight (AP-F12,
 * #936). The confirm button is disabled and reads `busyLabel`, Cancel is
 * disabled, and the dialog cannot be dismissed by Escape, the overlay or the
 * close button: on a phone a second tap or an accidental swipe used to close
 * the dialog over a request still running, with nothing on screen to say
 * whether it had happened. The caller closes it when the request settles.
 *
 * Pass `confirmDisabled` to hold the confirm button until the caller is
 * satisfied, for example until a name has been typed into `preview`.
 *
 * @param {{
 *   open: boolean,
 *   title: string,
 *   description?: string,
 *   preview?: React.ReactNode,
 *   confirmLabel?: string,
 *   cancelLabel?: string,
 *   busy?: boolean,
 *   busyLabel?: string,
 *   confirmDisabled?: boolean,
 *   onConfirm: () => void,
 *   onCancel: () => void,
 *   destructive?: boolean,
 * }} props
 */
export default function ConfirmModal({
  open,
  title,
  description,
  preview,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  busy = false,
  busyLabel = 'Working…',
  confirmDisabled = false,
  onConfirm,
  onCancel,
  destructive = true,
}) {
  /**
   * Refuse Escape and a pointer outside while busy, so the dialog cannot
   * close over a request still running: Radix asks before closing for both,
   * and the close button and anything else that reaches onOpenChange is
   * refused the same way below.
   */
  const holdWhileBusy = (event) => {
    if (busy) event.preventDefault();
  };
  return (
    <Dialog
      open={open}
      onOpenChange={(isOpen) => {
        if (!isOpen && !busy) onCancel();
      }}
    >
      <DialogContent
        className={preview ? 'sm:max-w-xl' : 'sm:max-w-md'}
        aria-busy={busy || undefined}
        onEscapeKeyDown={holdWhileBusy}
        onPointerDownOutside={holdWhileBusy}
        onInteractOutside={holdWhileBusy}
      >
        {/* A title or description that is one long word (a chapter or agent
            named with no spaces) used to make the dialog's contents wider
            than the dialog: the dialog lays its parts out in a grid, and a
            grid cell is never narrower than its content unless told it may
            be. So the box scrolled sideways and, on a phone, the confirm
            button's label was off the screen. `min-w-0` lets each part be
            narrower than its longest word, and `break-words` breaks only a
            word that cannot fit, so the whole title is still read. (The
            description already breaks long words: ui/dialog.jsx.) */}
        <DialogHeader className="min-w-0">
          <DialogTitle className="break-words">{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        {preview && <div className="mt-2 min-w-0">{preview}</div>}
        <DialogFooter className="gap-2 sm:gap-0">
          <Button variant="outline" onClick={onCancel} disabled={busy}>
            {cancelLabel}
          </Button>
          <Button
            variant={destructive ? 'destructive' : 'default'}
            onClick={onConfirm}
            disabled={busy || confirmDisabled}
            aria-busy={busy || undefined}
          >
            {busy ? busyLabel : confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
