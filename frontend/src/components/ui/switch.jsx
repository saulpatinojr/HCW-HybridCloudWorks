import React from 'react';
import * as SwitchPrimitives from '@radix-ui/react-switch';
import { cn } from '@/lib/utils';

// Grey only, from the theme tokens, and drawn only in the admin portal.
//
// On is a filled track in the main ink colour; off is a pale track with a
// grey edge. So on and off differ in shape (filled or outlined) as well as in
// the knob's side, and the control says on or off to a screen reader.
//
// The knob has a colour for each state, because one colour cannot stand out
// from both a dark track and a pale one. Contrast, knob against track
// (admin-colour.test.js holds each of these above 3 to 1):
//
//             on                       off
//   light     #FFFFFF on #18181B 17.7   #52525B on #F4F4F5 7.0
//   dark      #09090B on #FAFAFA 19.0   #A1A1AA on #27272A 5.8
//
// The on track against the off track is 16.2 to 1 in light and 14.2 in dark.
// The off track's edge is the knob's grey: 7.7 to 1 on the light card and
// 6.9 on the dark one.
const Switch = React.forwardRef(({ className, ...props }, ref) => (
  <SwitchPrimitives.Root
    className={cn(
      'peer inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:border-primary data-[state=checked]:bg-primary data-[state=unchecked]:border-muted-foreground data-[state=unchecked]:bg-muted',
      className
    )}
    {...props}
    ref={ref}
  >
    <SwitchPrimitives.Thumb
      className={cn(
        'pointer-events-none block h-5 w-5 rounded-full shadow transition-transform data-[state=checked]:bg-primary-foreground data-[state=unchecked]:bg-muted-foreground data-[state=checked]:translate-x-5 data-[state=unchecked]:translate-x-0'
      )}
    />
  </SwitchPrimitives.Root>
));

Switch.displayName = SwitchPrimitives.Root.displayName;

export { Switch };
