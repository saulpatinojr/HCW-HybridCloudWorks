import * as React from 'react';

import { cn } from '@/lib/utils';

/**
 * A card's corner and padding depend on where it is drawn.
 *
 *   site   the public site: an 8px corner and 24px padding, as it has always
 *          been. This is what a card gets when nothing says otherwise, so no
 *          public page changes.
 *   admin  the admin portal: a 12px corner and 16px padding, the sizes its
 *          written rules ask for (docs/standards/admin-design-system.md,
 *          "Spacing and cards"). The admin shell (pages/admin/AdminLayout.jsx)
 *          asks for it once, with <CardSize>, for every Page inside it.
 *
 * To change the admin's card everywhere, change the `admin` line here.
 *
 * A class a Page passes still wins, exactly as before: the size is only the
 * starting value, and `cn` lets `className` replace it, one side at a time
 * or all of it. So `<CardContent className="pt-0">`, `<CardHeader
 * className="pb-3">` and `<Card className="p-4">` mean what they say at
 * either size, and nothing is ever added twice.
 */
const CARD_SIZES = Object.freeze({
  site: { card: 'rounded-lg', header: 'p-6', content: 'p-6 pt-0', footer: 'p-6 pt-0' },
  admin: { card: 'rounded-xl', header: 'p-4', content: 'p-4 pt-0', footer: 'p-4 pt-0' },
});

const CardSizeContext = React.createContext('site');

/**
 * Draws every card inside it at the named size ("site" or "admin"). It is a
 * React context (a value a component hands to everything it renders, however
 * deep), so it also reaches a dialog or popover opened from inside it, which
 * the browser draws at the end of the page.
 */
function CardSize({ size, children }) {
  return <CardSizeContext.Provider value={size}>{children}</CardSizeContext.Provider>;
}

/** The classes for the size in force; an unknown name falls back to the site's. */
function useCardSize() {
  return CARD_SIZES[React.useContext(CardSizeContext)] ?? CARD_SIZES.site;
}

const Card = React.forwardRef(({ className, ...props }, ref) => {
  const size = useCardSize();
  return (
    <div
      ref={ref}
      className={cn(size.card, 'border bg-card text-card-foreground shadow-sm', className)}
      {...props}
    />
  );
});
Card.displayName = 'Card';

const CardHeader = React.forwardRef(({ className, ...props }, ref) => {
  const size = useCardSize();
  return (
    <div ref={ref} className={cn('flex flex-col space-y-1.5', size.header, className)} {...props} />
  );
});
CardHeader.displayName = 'CardHeader';

const CardTitle = React.forwardRef(({ className, ...props }, ref) => (
  <div
    role="heading"
    aria-level={3}
    ref={ref}
    className={cn('text-2xl font-semibold leading-none tracking-tight', className)}
    {...props}
  />
));
CardTitle.displayName = 'CardTitle';

const CardDescription = React.forwardRef(({ className, ...props }, ref) => (
  <p ref={ref} className={cn('text-sm text-muted-foreground', className)} {...props} />
));
CardDescription.displayName = 'CardDescription';

const CardContent = React.forwardRef(({ className, ...props }, ref) => {
  const size = useCardSize();
  return <div ref={ref} className={cn(size.content, className)} {...props} />;
});
CardContent.displayName = 'CardContent';

const CardFooter = React.forwardRef(({ className, ...props }, ref) => {
  const size = useCardSize();
  return <div ref={ref} className={cn('flex items-center', size.footer, className)} {...props} />;
});
CardFooter.displayName = 'CardFooter';

export { Card, CardHeader, CardFooter, CardTitle, CardDescription, CardContent, CardSize };
