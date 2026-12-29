/**
 * One item on the month or the week: its shape says whether the time is taken
 * and its colour what kind of thing it is (lib/calendarLook.js,
 * styles/calendar.css). Two things have marks of their own, and neither rests
 * on a colour alone (ADR 0033):
 *
 *   - a failed item takes the bad tone, with a dashed edge and a crossed circle;
 *   - an item that collides with another gets a warning triangle.
 *
 * An event to attend can carry the colour its owner gave it (#2228): its
 * entries (the event, its trip and its reminders) get a coloured edge on the
 * left, so what belongs together can be seen at a glance. The edge is never
 * the only sign: each entry also names its event.
 *
 * Nothing here is faded. Fading (an opacity) lowers the contrast of whatever
 * it covers, and took the text of a failed item under 4.5 to 1.
 *
 * The kind's word is in the item's name and tooltip. A button, so it opens
 * from the keyboard; draggable when it is content that can move, with the
 * Reschedule action in the opened item as the keyboard route to the same.
 */
import React from 'react';
import { AlertTriangle, XCircle } from 'lucide-react';
import { lookOf } from '@/lib/calendarLook';
import { toneClasses } from '@/lib/status';
import { DRAG_TYPE, formatTime, isReschedulable, kindMeta } from './calendarModel';
import { COLOR_EDGE } from '@/pages/admin/events/eventsModel';

/** The coloured edge of an item whose event has a colour, or ''. */
export const colorEdge = (item) => {
  const color = item?.meta?.color;
  return typeof color === 'string' && Object.hasOwn(COLOR_EDGE, color) ? COLOR_EDGE[color] : '';
};

// A failed item: the bad tone's soft background and text, and an edge in the
// same colour as the text (6.4 to 1 on the card), dashed.
export const FAILED_CHIP = `border-2 border-dashed border-bad ${toneClasses('bad').bg} ${toneClasses('bad').text}`;

/** The look of an item: failed first, then its kind's colour and shape. */
export const chipLook = (item) => (item.status === 'failed' ? FAILED_CHIP : lookOf(item));

/** What a screen reader calls an item, wherever it is drawn. */
export function itemName(item, conflict = false) {
  const time = item.allDay ? 'All day' : formatTime(item.start);
  const failed = item.status === 'failed' ? ', failed' : '';
  return `${kindMeta(item.kind).label}: ${item.title}, ${time}${failed}${conflict ? ', at the same time as another item' : ''}`;
}

/** The marks an item has beside its words. */
export function ItemMarks({ item, conflict }) {
  const failed = item.status === 'failed';
  if (!failed && !conflict) return null;
  return (
    <span className="flex shrink-0 gap-1">
      {failed && (
        <XCircle
          className={`h-4 w-4 ${toneClasses('bad').text}`}
          data-mark="failed"
          aria-hidden="true"
        />
      )}
      {conflict && (
        <span className={`rounded-sm ${toneClasses('warn').bg}`}>
          <AlertTriangle
            className={`h-4 w-4 ${toneClasses('warn').text}`}
            data-mark="clash"
            aria-hidden="true"
          />
        </span>
      )}
    </span>
  );
}

function startDrag(event, item) {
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

/**
 * @param {object} props
 * @param {object} props.item
 * @param {boolean} [props.conflict] it collides with another item
 * @param {boolean} [props.selected] it is the one open beside the calendar
 * @param {boolean} [props.named] false on a day a bar only passes through: its words are at its start
 * @param {(item: object) => void} [props.onSelect]
 */
export default function CalendarItemChip({
  item,
  conflict = false,
  selected,
  named = true,
  onSelect,
}) {
  const draggable = isReschedulable(item);
  const label = itemName(item, conflict);
  return (
    <button
      type="button"
      draggable={draggable}
      onDragStart={draggable ? (event) => startDrag(event, item) : undefined}
      onClick={(event) => {
        event.stopPropagation();
        onSelect?.(item);
      }}
      aria-label={label}
      aria-pressed={selected}
      title={label}
      data-kind={item.kind}
      data-status={item.status}
      data-color={item.meta?.color || undefined}
      className={`cal-item ${chipLook(item)} ${colorEdge(item)} ${draggable ? 'cursor-grab' : ''}`}
    >
      {named && (
        <span className="flex items-start gap-1">
          <span className="min-w-0 flex-1">
            {!item.allDay && <span className="cal-item-time">{formatTime(item.start)}</span>}
            <span className="cal-item-words">{item.title}</span>
          </span>
          <ItemMarks item={item} conflict={conflict} />
        </span>
      )}
    </button>
  );
}
