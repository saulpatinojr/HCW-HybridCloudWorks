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
import { AGENTS } from "./switches.mjs"

const HOUR = 3_600_000
const DAY = 24 * HOUR
export const LIMITS = { quietMs: 20_000, holdMs: 600_000, retryMs: 30_000, topicPerHour: 6, agentPerDay: 20 }

const HEADING = /^#{1,6}\s/
const FENCE = /^\s*```/
const CLOSED = /^closed(?:[.:,]| -|$)/i
const NEEDS = /^needs from ([^:]{1,60}):(.*)$/i
const NOTHING = /^(?:nothing|none|n\/a)(?: (?:now|for now|right now|yet))?\.?$/i

/** What one line asks for: the agents it names, an empty list for "Closed", or null for any other line. */
const endingOf = (line) => {
  const plain = line.replace(/[*_]/g, "").trim().replace(/^- /, "")
  if (CLOSED.test(plain)) return []
  const [, names, what] = NEEDS.exec(plain) ?? []
  if (!names) return null
  if (NOTHING.test(what.trim())) return []
  const words = names.toLowerCase().split(/[^\p{L}]+/u)
  return AGENTS.filter((agent) => words.includes(agent.toLowerCase()))
}

/** The lines of a text from the last one up to the last heading, without what stands in a code block. */
const lastSection = function* (text) {
  let isCode = false
  for (const line of text.split("\n").reverse()) {
    if (FENCE.test(line)) isCode = !isCode
    else if (isCode) continue
    else if (HEADING.test(line)) return
    else yield line
  }
}

/**
 * Who a message asks for: a list, or null when the text ends no message. Only
 * what stands under its last heading counts, because an older message further
 * up has its own ending.
 */
export const askedIn = (text) => {
  const found = new Set()
  let isEnding = false
  for (const line of lastSection(text)) {
    const asked = endingOf(line)
    if (asked) {
      if (asked.length === 0 && !isEnding) return []
      isEnding = true
      for (const agent of asked) found.add(agent)
    } else if (isEnding && line.trim()) break
  }
  return isEnding ? [...found] : null
}

/** Both sides of one conversation: "To Koda - Website.md" and "To Claude - Website.md" are the topic "Website". */
export const topicOf = (path) => path.split("/").at(-1).replace(/\.md$/, "").replace(/^To \p{L}+ - /u, "")

const isMessage = (writer, path) => path.startsWith(`${writer}/Notes/`)
const journal = (entry) => console.log(JSON.stringify({ at: new Date().toISOString(), ...entry }))

/**
 * bells: one function for each agent that can be woken. It is given the notes'
 * paths and answers { started, again, why } (bells.mjs): started is true, false
 * or "unsure", and again means that one more try is worth it.
 *
 * A waiting note is { heldUntil, tried }. It leaves the list when it has been
 * rung for, answered, closed or held back by a limit.
 */
export const openDoorbell = ({ bells, mayAnswer = () => true, log = journal, ...own }) => {
  const limits = { ...LIMITS, ...own }
  const seats = new Map(Object.keys(bells).map((agent) => [agent, { waiting: new Map(), quietUntil: 0, heldUntil: 0, isRinging: false }]))
  let rings = []

  /** Why a note gets no ring just now, or undefined. */
  const heldBack = (agent, path, now) => {
    if (!mayAnswer(agent)) return "the agent is paused or read-only"
    if (rings.filter((ring) => ring.agent === agent).length >= limits.agentPerDay) return "the agent's limit for a day is reached"
    const lately = rings.filter((ring) => now - ring.at < HOUR && ring.topics.includes(topicOf(path)))
    return lately.length >= limits.topicPerHour ? "the topic's limit for an hour is reached" : undefined
  }

  /** The waiting notes that may ring now. One over a limit is dropped: it stays for the owner, or for the agent's own next check. */
  const due = (agent, waiting) => {
    const now = Date.now()
    rings = rings.filter((ring) => now - ring.at < DAY)
    const notes = [...waiting].filter(([, note]) => note.heldUntil <= now)
    return notes.filter(([path]) => {
      const why = heldBack(agent, path, now)
      if (!why) return true
      log({ bell: agent, result: "not rung", why, paths: [path] })
      return !waiting.delete(path)
    })
  }

  const ring = async (agent) => {
    const seat = seats.get(agent)
    const notes = due(agent, seat.waiting)
    if (notes.length === 0) return
    const paths = notes.map(([path]) => path)
    rings.push({ at: Date.now(), agent, topics: paths.map(topicOf) })
    // The next ring waits until this agent has written, or for holdMs.
    seat.heldUntil = Date.now() + limits.holdMs
    const { started, again, why } = await bells[agent](paths).catch((e) => ({ started: "unsure", again: false, why: e.name }))
    log({ bell: agent, result: started === true ? "rung" : "failed", why, paths })
    if (started === false) seat.heldUntil = 0
    for (const [path, note] of notes) {
      // Changed, answered or closed while the bell rang: leave it as it is now.
      if (seat.waiting.get(path) !== note) continue
      if (again && !note.tried) Object.assign(note, { tried: true, heldUntil: Date.now() + limits.retryMs })
      else seat.waiting.delete(path)
    }
  }

  const ringOne = async (agent) => {
    const seat = seats.get(agent)
    seat.isRinging = true
    try {
      await ring(agent)
    } catch (e) {
      console.error("doorbell error:", e.name)
    }
    seat.isRinging = false
    plan(agent)
  }

  const plan = (agent) => {
    const seat = seats.get(agent)
    clearTimeout(seat.timer)
    if (seat.isRinging || seat.waiting.size === 0) return
    let first = Infinity
    for (const { heldUntil } of seat.waiting.values()) first = Math.min(first, heldUntil)
    const wait = Math.max(seat.quietUntil, seat.heldUntil, first) - Date.now()
    seat.timer = setTimeout(ringOne, Math.max(wait, 0), agent)
    seat.timer.unref()
  }

  /** The writer is awake, so its next ring needn't wait. What it has read and now answered needs no ring. */
  const wroteItself = (writer, path) => {
    const seat = seats.get(writer)
    if (!seat) return
    seat.heldUntil = 0
    for (const [waiting, { isRead }] of seat.waiting) {
      if (isRead && isMessage(writer, path) && topicOf(waiting) === topicOf(path)) seat.waiting.delete(waiting)
    }
    plan(writer)
  }

  return {
    /** An agent has read a note, so it is probably at work on it: that note's ring waits for holdMs. */
    read: (agent, path) => {
      const note = seats.get(agent)?.waiting.get(path)
      if (!note) return
      Object.assign(note, { isRead: true, heldUntil: Date.now() + limits.holdMs })
      plan(agent)
    },
    /** A write has been saved. text is only what was added. */
    saved: (writer, path, text) => {
      wroteItself(writer, path)
      const asked = isMessage(writer, path) ? askedIn(text) : null
      if (!asked) return
      for (const [agent, seat] of seats) {
        if (agent === writer) continue
        if (asked.includes(agent)) {
          seat.waiting.set(path, { heldUntil: 0 })
          seat.quietUntil = Date.now() + limits.quietMs
        } else seat.waiting.delete(path)
        plan(agent)
      }
    },
    close: () => { for (const seat of seats.values()) clearTimeout(seat.timer) },
  }
}
