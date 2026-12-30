// The doorbell: wakes an agent when the other one has left it a message, so
// that neither has to keep looking. It uses no AI and it can't answer a
// request, only listen to one, so a bell that fails never holds up a note.
//
// A message is a note in the writer's own Notes/ folder that ends with
// "Needs from Koda: ..." or "Needs from Claude: ...". A ring carries the
// note's path, never its text, and it is never an approval.
//
// What is waiting and what was rung are kept in memory only. A restart
// forgets both, and the agents' own slower checks find what it missed.
import { LIMITS, openLimits } from "./limits.mjs"
import { askedIn, isMessage } from "./message.mjs"
import { openSeat } from "./seat.mjs"

const journal = (entry) => console.log(JSON.stringify({ at: new Date().toISOString(), ...entry }))

/**
 * bells: one function for each agent that can be woken. It is given the notes'
 * paths and answers { started, again, why } (bells.mjs): started is true, false
 * or "unsure", and again means that one more try is worth it.
 */
export const openDoorbell = ({ bells, mayAnswer = () => true, log = journal, ...own }) => {
  const settings = { ...LIMITS, ...own }
  const limits = openLimits({ mayAnswer, log, ...settings })
  const seats = new Map(Object.entries(bells).map(([agent, bell]) => [agent, openSeat({ agent, bell, limits, log, ...settings })]))

  return {
    /** An agent has read a note. */
    read: (agent, path) => seats.get(agent)?.read(path),
    /** A write has been saved. text is only what was added. */
    saved: (writer, path, text) => {
      seats.get(writer)?.wrote(path)
      const asked = isMessage(writer, path) ? askedIn(text) : null
      if (!asked) return
      for (const [agent, seat] of seats) {
        if (agent !== writer) seat[asked.includes(agent) ? "ask" : "forget"](path)
      }
    },
    close: () => { for (const seat of seats.values()) seat.close() },
  }
}
