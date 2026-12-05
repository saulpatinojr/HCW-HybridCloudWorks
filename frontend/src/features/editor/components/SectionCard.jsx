import { GripVertical, EyeOff } from 'lucide-react';
import { badgeVariants } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

/**
 * A single draggable section chip in the section strip.
 *
 * Props are passed explicitly (not from context) because the parent ContentTab
 * instantiates useDragDrop and distributes the handlers here.
 *
 * The chip is a plain box holding two buttons side by side, "select" and
 * "Hide section", because a button inside another button cannot be reached
 * properly by a keyboard or a screen reader (#2064, item 7). The Hide button
 * shows all the time on a touch screen, which cannot hover; with a mouse it
 * shows while the pointer is over the chip or the chip has keyboard focus.
 */
export const HIDE_BUTTON_CLASS =
  'ml-auto mr-1 shrink-0 rounded p-0.5 text-muted-foreground transition-opacity hover:text-foreground ' +
  'pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100 pointer-fine:group-focus-within:opacity-100';

function chipState({ isDragging, isDraggingOver, isSelected }) {
  if (isDragging) return 'opacity-40 border-primary/30 scale-95';
  if (isDraggingOver) return 'border-primary bg-primary/10 shadow-md';
  if (isSelected) return 'ring-1 ring-primary border-primary bg-primary/5';
  return 'border-border hover:border-border/80 hover:bg-muted/40';
}

export function SectionCard({
  section,
  index,
  isSelected,
  isTextFrame,
  dragHandlers,
  isDragging,
  isDraggingOver,
  onSelect,
  onDisable,
}) {
  const dragProps = dragHandlers(index);

  return (
    <div
      {...dragProps}
      data-testid="section-card"
      className={cn(
        'group relative flex min-w-0 max-w-full items-center rounded-md border text-xs transition-all duration-150',
        chipState({ isDragging, isDraggingOver, isSelected })
      )}
    >
      <button
        type="button"
        aria-pressed={Boolean(isSelected)}
        onClick={() => onSelect(index)}
        className="flex min-w-0 cursor-pointer select-none items-center gap-1.5 rounded-md py-1.5 pl-2.5 pr-1 text-left"
      >
        <GripVertical
          className="h-3 w-3 shrink-0 cursor-grab text-muted-foreground"
          aria-hidden="true"
        />

        <span className="font-medium truncate max-w-[120px]">
          {section.level > 0 && (
            <span className="text-muted-foreground mr-1">{'#'.repeat(section.level)}</span>
          )}
          {section.title}
        </span>

        {isTextFrame && (
          <span className={cn(badgeVariants({ variant: 'outline' }), 'text-xs h-4 px-1 ml-0.5')}>
            Frame
          </span>
        )}
      </button>

      <button
        type="button"
        aria-label="Hide section"
        className={HIDE_BUTTON_CLASS}
        onClick={(e) => {
          e.stopPropagation();
          onDisable(index);
        }}
      >
        <EyeOff className="h-3 w-3" aria-hidden="true" />
      </button>
    </div>
  );
}
