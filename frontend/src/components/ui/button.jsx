import { cn } from '@/lib/utils';
import { Slot } from '@radix-ui/react-slot';
import { cva } from 'class-variance-authority';
import React from 'react';

// The height, the side space and the corner are the scheme's own (`--h-control`,
// `--px-control` and `--r-btn` in index.css): 48px and round on HCW's pages and
// in the admin portal, square on Terraform's.
//
// Under a finger (`pointer-coarse`) every size is at least 44px tall, and an
// icon button 44px wide too. A mouse keeps the smaller sizes. See
// docs/standards/site-design-system.md, "Controls".
const buttonVariants = cva(
  'inline-flex items-center justify-center rounded-btn text-(length:--text-button) font-semibold ring-offset-background transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50',
  {
    variants: {
      variant: {
        default: 'bg-primary text-primary-foreground hover:bg-primary/90',
        destructive: 'bg-destructive text-destructive-foreground hover:bg-destructive/90',
        outline: 'border border-input bg-card hover:bg-accent hover:text-accent-foreground',
        secondary: 'bg-secondary text-secondary-foreground hover:bg-secondary/80',
        ghost: 'hover:bg-accent hover:text-accent-foreground',
        link: 'text-primary underline-offset-4 hover:underline',
      },
      size: {
        default: 'h-(--h-control) px-(--px-control) py-2 pointer-coarse:min-h-(--touch)',
        sm: 'pointer-coarse:min-h-(--touch) h-(--h-control-sm) px-4',
        lg: 'h-(--h-control-lg) px-8',
        'icon-sm':
          'size-(--h-control-sm) shrink-0 pointer-coarse:min-h-(--touch) pointer-coarse:min-w-(--touch)',
        icon: 'size-(--h-control) pointer-coarse:min-h-(--touch) pointer-coarse:min-w-(--touch)',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  }
);

const Button = React.forwardRef(({ className, variant, size, asChild = false, ...props }, ref) => {
  const Comp = asChild ? Slot : 'button';
  return <Comp className={cn(buttonVariants({ variant, size, className }))} ref={ref} {...props} />;
});
Button.displayName = 'Button';

export { Button, buttonVariants };
