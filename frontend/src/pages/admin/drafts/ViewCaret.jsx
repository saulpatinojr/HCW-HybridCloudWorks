/**
 * The caret in the heading of the body and of the preview. It points the way
 * its column will grow: a press shows that column alone, and a second press
 * brings the other one back. The columns are stacked on a narrower screen, so
 * the caret points down or up there.
 */
import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';

export default function ViewCaret({ column, view, onView }) {
  const alone = view === column;
  const label = alone ? 'Show the body and the preview' : `Show only the ${column}`;
  // The body is on the left, so it grows to the right; alone, it can only shrink back.
  const Icon = (column === 'body') !== alone ? ChevronRight : ChevronLeft;
  return (
    <Button
      type="button"
      size="icon"
      variant="ghost"
      className="ml-auto h-9 w-9 shrink-0"
      aria-label={label}
      title={label}
      onClick={() => onView(alone ? 'both' : column)}
    >
      <Icon className="h-5 w-5 rotate-90 xl:rotate-0" aria-hidden="true" />
    </Button>
  );
}
