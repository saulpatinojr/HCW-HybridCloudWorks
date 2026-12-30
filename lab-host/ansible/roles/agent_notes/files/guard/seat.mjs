// One agent's side of the doorbell: the notes that wait for it, and its bell.
//
// A waiting note is { heldUntil, isTried, isRead }. It leaves the list when it
// has been rung for, answered, closed, or held back by a limit.
import { isMessage, topicOf } from "./message.mjs"

const NOT_SURE = (e) => ({ started: "unsure", again: false, why: e.name })

export const openSeat = ({ agent, bell, limits, log, quietMs, holdMs, retryMs }) => {
  const waiting = new Map()
  let quietUntil = 0
  let heldUntil = 0
  let isRinging = false
  let timer

  /** The notes to ring for now. One over a limit is dropped: it stays for the owner, or for the agent's own next check. */
  const due = () => {
    const notes = [...waiting].filter(([, note]) => note.heldUntil <= Date.now())
    const [ringing, dropped] = [[], []]
    for (const entry of notes) (limits.allow(agent, entry[0]) ? ringing : dropped).push(entry)
    for (const [path] of dropped) waiting.delete(path)
    return ringing
  }

  const settle = (notes, again) => {
    for (const [path, note] of notes) {
      // Changed, answered or closed while the bell rang: leave it as it is now.
      if (waiting.get(path) !== note) continue
      if (again && !note.isTried) Object.assign(note, { isTried: true, heldUntil: Date.now() + retryMs })
      else waiting.delete(path)
    }
  }

  const ring = async (notes) => {
    const paths = notes.map(([path]) => path)
    limits.count(agent, paths)
    // The next ring waits until this agent has written, or for holdMs.
    heldUntil = Date.now() + holdMs
    const { started, again, why } = await bell(paths).catch(NOT_SURE)
    log({ bell: agent, result: started === true ? "rung" : "failed", why, paths })
    if (started === false) heldUntil = 0
    settle(notes, again)
  }

  const ringNow = async () => {
    isRinging = true
    try {
      const notes = due()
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
    let first = Infinity
    for (const note of waiting.values()) first = Math.min(first, note.heldUntil)
    timer = setTimeout(ringNow, Math.max(quietUntil - Date.now(), heldUntil - Date.now(), first - Date.now(), 0))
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
      const isAnswer = ([waitingPath, note]) => note.isRead && isMessage(agent, path) && topicOf(waitingPath) === topicOf(path)
      for (const [answered] of [...waiting].filter(isAnswer)) waiting.delete(answered)
      plan()
    },
    close: () => clearTimeout(timer),
  }
}
