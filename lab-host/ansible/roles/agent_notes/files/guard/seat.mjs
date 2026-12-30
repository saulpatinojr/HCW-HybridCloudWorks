// One agent's side of the doorbell: the notes that wait for it, and its bell.
//
// A waiting note is { heldUntil, isTried, isRead }. It leaves the list when it
// has been rung for, answered, closed, or held back by a limit.
import { isMessage, topicOf } from "./message.mjs"

const NOT_SURE = (e) => ({ started: "unsure", again: false, why: e.name })

/** Takes the notes that are due. One that isn't allowed leaves the list: it stays for the owner, or for the agent's own next check. */
const due = (waiting, isAllowed) => {
  const notes = [...waiting].filter(([, note]) => note.heldUntil <= Date.now())
  return notes.filter(([path]) => isAllowed(path) || !waiting.delete(path))
}

/** After a ring: off the list, or once more after retryMs. */
const settle = (waiting, notes, again, retryMs) => {
  // A note that was changed, answered or closed while the bell rang stays as it is now.
  for (const [path, note] of notes.filter(([path, note]) => waiting.get(path) === note)) {
    if (again && !note.isTried) Object.assign(note, { isTried: true, heldUntil: Date.now() + retryMs })
    else waiting.delete(path)
  }
}

/** Takes off what the agent has read and, by writing at this path, answered. */
const takeAnswered = (waiting, agent, path) => {
  if (!isMessage(agent, path)) return
  for (const [waitingPath, note] of [...waiting]) {
    if (note.isRead && topicOf(waitingPath) === topicOf(path)) waiting.delete(waitingPath)
  }
}

const firstDue = (waiting) => [...waiting.values()].reduce((first, note) => Math.min(first, note.heldUntil), Infinity)

export const openSeat = ({ agent, bell, limits, log, quietMs, holdMs, retryMs }) => {
  const waiting = new Map()
  let quietUntil = 0
  let heldUntil = 0
  let isRinging = false
  let timer

  const ring = async (notes) => {
    const paths = notes.map(([path]) => path)
    limits.count(agent, paths)
    // The next ring waits until this agent has written, or for holdMs.
    heldUntil = Date.now() + holdMs
    const { started, again, why } = await bell(paths).catch(NOT_SURE)
    log({ bell: agent, result: started === true ? "rung" : "failed", why, paths })
    if (started === false) heldUntil = 0
    settle(waiting, notes, again, retryMs)
  }

  const ringNow = async () => {
    isRinging = true
    try {
      const notes = due(waiting, (path) => limits.allow(agent, path))
      if (notes.length > 0) await ring(notes)
    } catch (e) {
      console.error("doorbell error:", e.name)
    }
    isRinging = false
    plan()
  }

  const plan = () => {
    clearTimeout(timer)
    if (isRinging || waiting.size === 0) return
    const at = Math.max(quietUntil, heldUntil, firstDue(waiting))
    timer = setTimeout(ringNow, Math.max(at - Date.now(), 0))
    timer.unref()
  }

  return {
    /** A message asks for this agent. */
    ask: (path) => {
      waiting.set(path, { heldUntil: 0 })
      quietUntil = Date.now() + quietMs
      plan()
    },
    /** It no longer does. */
    forget: (path) => {
      waiting.delete(path)
      plan()
    },
    /** The agent has opened a note, so it is probably at work on it: that note's ring waits for holdMs. */
    read: (path) => {
      const note = waiting.get(path)
      if (note) Object.assign(note, { isRead: true, heldUntil: Date.now() + holdMs })
      plan()
    },
    /** The agent has written, so it is awake and its next ring needn't wait. What it has read and now answered needs no ring. */
    wrote: (path) => {
      heldUntil = 0
      takeAnswered(waiting, agent, path)
      plan()
    },
    close: () => clearTimeout(timer),
  }
}
