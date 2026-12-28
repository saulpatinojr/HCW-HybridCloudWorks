/** How many items are waiting on a Page (its badge), or 0 for a Page without one. */
export const pageCount = (item, counts) => (item.badgeKey ? (counts?.[item.badgeKey] ?? 0) : 0);

/**
 * The total waiting across a Blade's Pages. The pages that are live are not
 * waiting for anyone, so they are counted on their own page and not here.
 */
export const bladeCount = (group, counts) =>
  group.items
    .filter((item) => item.badgeKey !== 'live')
    .reduce((sum, item) => sum + pageCount(item, counts), 0);

/** "3", or "99+" past two digits. */
export const shownCount = (count) => (count > 99 ? '99+' : String(count));

/** A control's name with its count in it, so a screen reader hears it. */
export const nameWithCount = (label, count) => (count > 0 ? `${label}, ${count} waiting` : label);
