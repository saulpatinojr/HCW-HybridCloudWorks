/**
 * The short code for the personal calendar, in a box over the Setup tab.
 * Closing it stops nothing: the card keeps a button that shows the code
 * again, and Microsoft takes the code for about fifteen minutes.
 */
import React from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { SignInCode } from '@/components/admin/calendar/outside/ConnectOutlook';

export default function CodeDialog({ code, open, onClose }) {
  return (
    <Dialog open={open && Boolean(code)} onOpenChange={(next) => !next && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Connect your personal calendar</DialogTitle>
          <DialogDescription>
            Microsoft asks whether HCW may read and change your calendars. HCW writes only to the
            one it makes, named HCW.
          </DialogDescription>
        </DialogHeader>
        {code && (
          <SignInCode
            waiting={code.waiting}
            step={code.step}
            onEnded={(reason) => {
              code.onEnded(reason);
              onClose();
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
