// The bell of an agent that can't be called: a small script of its own asks
// here every minute, without any AI, and wakes the agent on a "yes". It is
// told yes or no and the ring's number, never a note's path or its text.
import { Answer, same } from "./answers.mjs"
import { isMessage, topicOf } from "./message.mjs"

/**
 * ring changes only with a new ring. A script that remembers the last number
 * it woke its agent for does so once for each ring, even when the next message
 * comes between two looks. It is a time in milliseconds, so it also grows
 * after a restart.
 */
export const openMailbox = (agent) => {
  const unopened = new Set()
  let ring = 0
  const takeOff = (path) => { unopened.delete(path) }

  return {
    bell: async (paths) => {
      for (const path of paths) unopened.add(path)
      ring = Math.max(ring + 1, Date.now())
      return { started: true, again: false, why: "waits to be asked for" }
    },
    /** A new message counts once its ring is due, so the limits hold here too. */
    ask: () => {},
    /** It no longer asks for this agent, or the agent has opened it. */
    forget: takeOff,
    read: takeOff,
    /** The agent has answered: what waits in that conversation is done, opened or not. */
    wrote: (path) => {
      if (!isMessage(agent, path)) return
      for (const waiting of [...unopened]) if (topicOf(waiting) === topicOf(path)) takeOff(waiting)
    },
    state: () => ({ mail: unopened.size > 0 ? "yes" : "no", ring }),
  }
}

/** GET /mail, for Koda's script. Its key opens this address and nothing else. With no such key set it isn't there. */
export const mail = ({ keys: { mailKey }, doorbell }, req, bearer) => {
  if (!mailKey) throw new Answer(404, { error: "not found" })
  if (!bearer || !same(bearer, mailKey)) throw new Answer(401, { error: "this address needs the key of Koda's bell" })
  if (req.method !== "GET") throw new Answer(405, { error: "method not allowed" })
  throw new Answer(200, doorbell.mailFor("Koda"))
}
