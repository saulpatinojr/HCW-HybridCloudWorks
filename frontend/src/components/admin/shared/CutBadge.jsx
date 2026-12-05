/**
 * CutBadge — a badge whose text is cut with "…" when it is too long, with the
 * whole text kept on hover (`title`), the way the "sent from" chip
 * (OriginChip) does it. Used for chips whose text comes from the record (a
 * provider, a language), which can be any length: a long one pushed the
 * review pages sideways on a phone (#2064, item 23).
 *
 * The cut needs an inner span: "…" is drawn only by a box that holds the text
 * itself, and a badge lays its text out as a row.
 */
import React from 'react';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

/** At most 16rem wide, and never wider than the line it sits on. */
export const CUT_CHIP_WIDTH = 'max-w-[min(100%,16rem)]';

export default function CutBadge({ text, title, className = '', children, ...props }) {
  return (
    <Badge {...props} className={cn(CUT_CHIP_WIDTH, 'min-w-0', className)} title={title ?? text}>
      {children}
      <span className="min-w-0 truncate">{text}</span>
    </Badge>
  );
}
