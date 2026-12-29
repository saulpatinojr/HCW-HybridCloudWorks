/**
 * outlook-calendar/invites.js: the optional invitation to the owner's work
 * address. OFF unless the owner switches it on, and it stands alone: take
 * this file away, with its two lines in sync.js and its box on the page, and
 * nothing else changes.
 *
 * WHY IT EXISTS. A calendar subscribed to at work shows the owner the blocks,
 * but a coworker's scheduler reads the main calendar only, so it may still
 * offer that hour. An ordinary invitation lands on the main calendar, and
 * once it is accepted the hour is taken for everyone.
 *
 * WHAT IT SENDS. The block's own words, for each talk and each exam, to one
 * address the owner typed on the page. The address is a setting, never in
 * the code, a log or an audit row. Microsoft sends the invitation, the
 * change and the cancellation when the address is put on the block or taken
 * off it; this site sends no mail.
 */

/** The blocks that are worth a place on the main work calendar. */
export const INVITED_GROUPS = Object.freeze(['talks', 'exams']);

export const NO_INVITE = Object.freeze({ enabled: false, address: '' });

/** The people on a block: the owner's work address, or nobody. */
export function attendeesOf(block, invite) {
  if (!invite?.enabled || !invite.address || !INVITED_GROUPS.includes(block.group)) return [];
  return [{ type: 'required', emailAddress: { address: invite.address } }];
}
