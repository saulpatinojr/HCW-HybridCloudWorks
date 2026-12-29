/** A talk's start, end and time zone: how the form holds them and when a save sends them. */
import { DEFAULT_TIME_ZONE } from '@/lib/wallTime';

/** A stored row's hours, as the form holds them; empty, in the owner's zone, for a talk with none. */
export const storedHours = (fd) => ({
  startTime: fd?.startTime || '',
  endTime: fd?.endTime || '',
  timeZone: fd?.timeZone || DEFAULT_TIME_ZONE,
});

/**
 * A talk's hours, sent together and only when they changed: a server from
 * before they existed refuses a field it does not know, so every other save
 * keeps working while the server waits for its update.
 */
export function hoursChange(form, opened) {
  const read = (from) => {
    const startTime = from?.startTime || null;
    return {
      startTime,
      endTime: (startTime && from.endTime) || null,
      timeZone: startTime ? from.timeZone || DEFAULT_TIME_ZONE : null,
    };
  };
  const now = read(form);
  const then = read(opened);
  return Object.keys(now).some((key) => now[key] !== then[key]) ? now : {};
}
