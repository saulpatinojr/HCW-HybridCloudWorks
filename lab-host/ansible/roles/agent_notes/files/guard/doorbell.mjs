// The doorbell: wakes Koda or Claude when another agent has left it a message,
// so that neither has to keep looking. It uses no AI and it can't answer a
// request, only listen to one, so a bell that fails never holds up a note.
//
// A message is a note in the writer's own Notes/ folder that ends with
// "Needs from Koda: ..." or "Needs from Claude: ...". A ring carries the
// note's path, never its text, and it is never an approval. Gemini's messages
// ring too, but Gemini has no bell: nothing outside its app can wake it.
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
 * mailboxes: one for each agent whose bell is asked for, not called (mailbox.mjs).
 */
export const openDoorbell = ({ bells = {}, mailboxes = {}, mayAnswer = () => true, log = journal, ...own }) => {
  const settings = { ...LIMITS, ...own }
  const limits = openLimits({ mayAnswer, log, ...settings })
  const seatFor = (agent, bell) => openSeat({ agent, bell, limits, log, ...settings })
  // For each agent, all that has to hear what happens to a note.
  const desks = new Map([
    ...Object.entries(bells).map(([agent, bell]) => [agent, [seatFor(agent, bell)]]),
    ...Object.entries(mailboxes).map(([agent, mailbox]) => [agent, [seatFor(agent, mailbox.bell), mailbox]]),
  ])
  const tell = (agent, what, path) => { for (const listener of desks.get(agent) ?? []) listener[what](path) }

  return {
    /** An agent has read a note. */
    read: (agent, path) => tell(agent, "read", path),
    /** A write has been saved. text is only what was added. */
    saved: (writer, path, text) => {
      tell(writer, "wrote", path)
      const asked = isMessage(writer, path) ? askedIn(text) : null
      if (!asked) return
      for (const agent of desks.keys()) {
        if (agent !== writer) tell(agent, asked.includes(agent) ? "ask" : "forget", path)
      }
    },
    /** What an agent's script is told: "yes" only while the agent may answer. */
    mailFor: (agent) => (mayAnswer(agent) ? mailboxes[agent].state() : { ...mailboxes[agent].state(), mail: "no" }),
    close: () => { for (const [seat] of desks.values()) seat.close() },
  }
}
