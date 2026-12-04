/**
 * Which agent switch opens a sending Page to an agent key, and what a key
 * is told when it is refused. Kept apart from origin-ref.js so that file
 * stays within the complexity limit (#1951).
 *
 * A Page that names no switch (`agentSection: null`, the Recording Hub) is
 * never open to a key, whatever switches it has on.
 */

/** Whether one Page's switch is among `on`; always false for a Page with none. */
export const switchIsOn = (page, on) =>
  typeof page.agentSection === "string" &&
  page.agentSection !== "" &&
  on.includes(page.agentSection);

/**
 * The sentence an agent key reads when it may not send work for a Page.
 * For a Page with no switch, "its switch is off" would suggest one could be
 * turned on, so it is told that no key may.
 */
export const refusalFor = (page) =>
  page.agentSection
    ? "This key may not send work for this Page: its switch for that section is off."
    : "This key may not send work for this Page: no agent key may send work for it.";
