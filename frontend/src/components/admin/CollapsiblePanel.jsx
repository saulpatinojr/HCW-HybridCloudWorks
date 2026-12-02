/**
 * The shell for an admin panel that opens on demand: the Publish page's
 * "Images: re-host hotlinked". (The Review Queue's "Import drafts from the
 * repository" used it too, until that moved to the Drafts page.)
 *
 * A card with a title, the question mark that says what the panel is for
 * (#1951: explanations are one press away, not on the page), and a toggle
 * button; the body exists only while the panel is open, which is what lets a
 * panel whose body calls an API read on open rather than on page mount. An
 * error, when there is one, is the first line of the body.
 */
import React from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import CardHeading from '@/components/admin/shared/CardHeading';

/** The spinner line a panel shows while its body loads. */
export function PanelLoading({ children }) {
  return (
    <p className="flex items-center gap-2 text-sm text-muted-foreground">
      <Loader2 className="h-4 w-4 animate-spin" />
      {children}
    </p>
  );
}

/**
 * @param {{
 *   title: string,
 *   description: React.ReactNode, // what the question mark beside the title says
 *   icon?: React.ComponentType<{ className?: string }>,
 *   toggleLabel: string,
 *   open: boolean,
 *   onToggle: () => void,
 *   error?: string,
 *   children?: React.ReactNode,
 * }} props
 */
export default function CollapsiblePanel({
  title,
  description,
  icon: Icon,
  toggleLabel,
  open,
  onToggle,
  error,
  children,
}) {
  return (
    <Card>
      <CardHeading
        title={title}
        titleClassName="text-base"
        actions={
          <Button variant="outline" size="sm" onClick={onToggle} aria-expanded={open}>
            {Icon && <Icon className="h-4 w-4 mr-2" />}
            {toggleLabel}
          </Button>
        }
      >
        {description}
      </CardHeading>

      {open && (
        <CardContent>
          <div className="space-y-3 border-t pt-4">
            {error && <p className="text-sm text-destructive">{error}</p>}
            {children}
          </div>
        </CardContent>
      )}
    </Card>
  );
}
