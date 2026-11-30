import * as React from 'react';
import { cva } from 'class-variance-authority';

import { cn } from '@/lib/utils';

const badgeVariants = cva(
  'inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2',
  {
    variants: {
      variant: {
        default: 'border-transparent bg-primary text-primary-foreground hover:bg-primary/80',
        secondary:
          'border-transparent bg-secondary text-secondary-foreground hover:bg-secondary/80',
        destructive:
          'border-transparent bg-destructive text-destructive-foreground hover:bg-destructive/80',
        outline: 'text-foreground',
        // A state, named: ok (healthy, done, live), warn (needs attention)
        // and bad (failed). These are the same classes toneClasses() in
        // lib/status.js gives as `box`; they are written out here so the
        // public pages that use a badge do not load the admin's status
        // module. badge.test.jsx fails if the two ever differ.
        ok: 'border-ok-border bg-ok-soft text-ok',
        warn: 'border-warn-border bg-warn-soft text-warn',
        bad: 'border-bad-border bg-bad-soft text-bad',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  }
);

function Badge({ className, variant, ...props }) {
  return <div className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export { Badge, badgeVariants };
