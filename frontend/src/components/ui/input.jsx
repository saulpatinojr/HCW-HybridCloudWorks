import * as React from 'react';
import { cn } from '@/lib/utils';

// The box takes its spoken name (what a screen reader says for it) from a
// <label> tied to its id, or from an `aria-label` the caller passes. It never
// makes one from the placeholder: an aria-label outranks a visible label, so
// the grey example text would be read out in place of the label (#1958).
// inputs-have-names.test.js holds every <Input> under src to having a name.
//
// Under a finger a field is 44px tall with 16px text: index.css says so for
// every field at once ("Fields under a finger").
const Input = React.forwardRef(({ className, type, ...props }, ref) => {
  return (
    <input
      type={type}
      className={cn(
        'flex h-(--h-control) w-full rounded-md border border-input bg-card px-3 py-2 text-sm ring-offset-background file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50',
        className
      )}
      ref={ref}
      {...props}
    />
  );
});
Input.displayName = 'Input';

export { Input };
