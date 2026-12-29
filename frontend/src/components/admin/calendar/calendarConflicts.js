/**
 * The Calendar's collision rules (ADR 0033 §4, split out of calendarModel.js
 * in PR #841). The page warns; it does not forbid.
 *
 *  - Two things that go out in one quarter hour crowd the audience and, for
 *    social, can trip a platform's rate limit.
 *  - Two things that take the owner's time cannot overlap: a talk and an exam
 *    at two o'clock are one too many. A talk and an article at one time are
 *    not, since the article needs nobody.
 */
import { groupOfKind, shapeOf } from '@/lib/calendarLook';

export const SLOT_MS = 15 * 60 * 1000;

/** The quarter-hour slot an instant falls in, or null when it does not parse. */
export function slotOf(start) {
  const t = Date.parse(start);
  return Number.isFinite(t) ? Math.floor(t / SLOT_MS) : null;
}

/** Only things still to go out can collide: not all-day ones, not those already published or sent. */
const goesOut = (item) =>
  !item.allDay && groupOfKind(item.kind) === 'site' && !['published', 'sent'].includes(item.status);

/** A thing with hours that takes the owner's time, or may. */
const takesTime = (item) =>
  !item.allDay && Boolean(item.end) && ['busy', 'hold'].includes(shapeOf(item));

/** The things that take time while `item` does. */
export function overlapsOf(item, items) {
  if (!item || !takesTime(item)) return [];
  const from = Date.parse(item.start);
  const to = Date.parse(item.end);
  return (items || []).filter(
    (other) =>
      other.id !== item.id &&
      takesTime(other) &&
      Date.parse(other.start) < to &&
      Date.parse(other.end) > from
  );
}

/** Ids of the items that collide with another, by either rule. */
export function findConflicts(items) {
  const bySlot = new Map();
  for (const item of (items || []).filter(goesOut)) {
    const slot = slotOf(item.start);
    if (slot === null) continue;
    if (!bySlot.has(slot)) bySlot.set(slot, []);
    bySlot.get(slot).push(item.id);
  }
  const crowded = [...bySlot.values()].filter((ids) => ids.length > 1).flat();
  const doubled = (items || []).filter((item) => overlapsOf(item, items).length > 0);
  return new Set([...crowded, ...doubled.map((item) => item.id)]);
}
