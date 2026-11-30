/**
 * One item on the grid: its kind's icon and word, the time, and a failure or
 * conflict mark when it has one. Every kind is the same grey; only a failed
 * item has a colour, with a dashed edge and a warning mark as well (ADR 0033:
 * colour is never the only signal). The word is in the chip's name and
 * tooltip, and is printed on the chip where there is room (`showKind`). A button, so it opens from the keyboard; draggable when it is
 * content that can move, with the Reschedule action in the preview as the
 * keyboard route to the same change.
 */
import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { toneClasses } from '@/lib/status';
import { DRAG_TYPE, KIND_CHIP, formatTime, isReschedulable, kindMeta } from './calendarModel';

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
      className={`flex w-full items-center gap-1 rounded border px-1.5 py-0.5 text-left text-xs leading-tight hover:ring-2 hover:ring-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
        failed ? `border-dashed ${toneClasses('bad').box}` : KIND_CHIP
      } ${['published', 'sent', 'done'].includes(item.status) ? 'opacity-80' : ''} ${draggable ? 'cursor-grab' : ''}`}
    >
      <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
      {showKind && <span className="shrink-0 font-medium">{meta.label}</span>}
      {!compact && (
        <span className="shrink-0 tabular-nums text-xs opacity-80">
          {item.allDay ? '' : formatTime(item.start)}
        </span>
      )}
      <span className="min-w-0 flex-1 truncate">{item.title}</span>
      {(failed || conflict) && (
        <AlertTriangle
          className={`h-3 w-3 shrink-0 ${toneClasses(failed ? 'bad' : 'warn').text}`}
          aria-hidden="true"
        />
      )}
    </button>
  );
}
