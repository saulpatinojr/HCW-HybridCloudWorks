/**
 * One item on the grid: its kind's icon and word, the time, and a failure or
 * clash mark when it has one. Every kind is the same grey. Only two things
 * have a colour, and neither rests on the colour alone (ADR 0033):
 *
 *   - a failed item takes the bad tone, with a dashed edge and a crossed circle;
 *   - two items in one slot each get a warning triangle.
 *
 * An event to attend can carry the colour its owner gave it (#2228): its
 * entries (the event, its trip and its reminders) get a coloured edge on the
 * left, so what belongs together can be seen at a glance. The edge is never
 * the only sign: each entry also names its event.
 *
 * Nothing on a chip is faded. Fading (an opacity) lowers the contrast of
 * whatever it covers, and took the text of a failed item under 4.5 to 1.
 * An item that is over (published, sent, done) is shown in the secondary
 * grey instead, and so is the time on a chip.
 *
 * The kind's word is in the chip's name and tooltip, and is printed on the
 * chip where there is room (`showKind`). A button, so it opens from the
 * keyboard; draggable when it is content that can move, with the Reschedule
 * action in the preview as the keyboard route to the same change.
 */
import React from 'react';
import { AlertTriangle, XCircle } from 'lucide-react';
import { toneClasses } from '@/lib/status';
import { DRAG_TYPE, KIND_CHIP, formatTime, isReschedulable, kindMeta } from './calendarModel';
import { COLOR_EDGE } from '@/pages/admin/events/eventsModel';

/** The coloured edge of an item whose event has a colour, or ''. */
export const colorEdge = (item) => {
  const color = item?.meta?.color;
  return typeof color === 'string' && Object.hasOwn(COLOR_EDGE, color) ? COLOR_EDGE[color] : '';
};

// A failed item: the bad tone's soft background and text, and an edge in the
// same colour as the text (6.4 to 1 on the card), dashed.
export const FAILED_CHIP = `border-dashed border-bad ${toneClasses('bad').bg} ${toneClasses('bad').text}`;

// An item that is over: the grey chip, with its text in the secondary grey.
export const OVER_CHIP = 'border-border bg-muted text-muted-foreground';

const OVER = ['published', 'sent', 'done'];

/** The chip's look: failed first, then over, then the plain grey. */
function chipLook(item) {
  if (item.status === 'failed') return FAILED_CHIP;
  return OVER.includes(item.status) ? OVER_CHIP : KIND_CHIP;
}

export default function CalendarItemChip({
  item,
  conflict = false,
  compact = false,
  showKind = false,
  onSelect,
}) {
  const meta = kindMeta(item.kind);
  const { Icon } = meta;
  const failed = item.status === 'failed';
  const draggable = isReschedulable(item);
  const time = item.allDay ? 'All day' : formatTime(item.start);
  const label = `${meta.label}: ${item.title}, ${time}${failed ? ', failed' : ''}${conflict ? ', shares a slot with another item' : ''}`;

  return (
    <button
      type="button"
      draggable={draggable}
      onDragStart={
        draggable
          ? (event) => {
              event.dataTransfer.setData(
                DRAG_TYPE,
                JSON.stringify({
                  source: 'calendar',
                  contentId: item.sourceId,
                  start: item.start,
                  publishTarget: item.meta?.publishTarget || null,
                })
              );
              event.dataTransfer.effectAllowed = 'move';
            }
          : undefined
      }
      onClick={(event) => {
        event.stopPropagation();
        onSelect?.(item);
      }}
      aria-label={label}
      title={label}
      data-kind={item.kind}
      data-status={item.status}
      data-color={item.meta?.color || undefined}
      className={`flex w-full items-center gap-1 rounded-md border px-2 py-0.5 text-left text-sm leading-tight hover:ring-2 hover:ring-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${chipLook(item)} ${colorEdge(item)} ${draggable ? 'cursor-grab' : ''}`}
    >
      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
      {showKind && <span className="shrink-0 font-medium">{meta.label}</span>}
      {!compact && (
        <span className={`shrink-0 tabular-nums text-sm ${failed ? '' : 'text-muted-foreground'}`}>
          {item.allDay ? '' : formatTime(item.start)}
        </span>
      )}
      <span className="min-w-0 flex-1 truncate">{item.title}</span>
      {failed && (
        <XCircle
          className={`h-4 w-4 shrink-0 ${toneClasses('bad').text}`}
          data-mark="failed"
          aria-hidden="true"
        />
      )}
      {conflict && (
        <AlertTriangle
          className={`h-4 w-4 shrink-0 ${toneClasses('warn').text}`}
          data-mark="clash"
          aria-hidden="true"
        />
      )}
    </button>
  );
}
