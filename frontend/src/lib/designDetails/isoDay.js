const DAY = new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeZone: 'UTC' });

/** `2026-12-28` as "December 28, 2026", the same day in every time zone. */
export const formatIsoDay = (day) => DAY.format(new Date(`${day}T00:00:00Z`));
