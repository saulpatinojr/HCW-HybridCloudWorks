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
const CLOSED = /^closed(?:[.:]|$)/i
const NEEDS = /^needs from ([^:]{1,60}):(.*)$/i
const NOTHING = /^(?:nothing|none|n\/a)(?: (?:now|for now|right now|yet))?\.?$/i

/** What one line asks for: the agents it names, an empty list for "Closed", or null for any other line. */
const endingOf = (line) => {
  const plain = line.replace(/[*_>]/g, "").trim().replace(/^- /, "")
  if (CLOSED.test(plain)) return []
  const [, names, what] = NEEDS.exec(plain) ?? []
  if (!names) return null
  if (NOTHING.test(what.trim())) return []
  const words = names.toLowerCase().split(/[^\p{L}]+/u)
  return AGENTS.filter((agent) => words.includes(agent.toLowerCase()))
}

/**
 * Who a message asks for: a list, or null when the text ends no message. Only
 * what stands under its last heading counts, because an older message further
 * up has its own ending.
 */
export const askedIn = (text) => {
  let found = null
  for (const line of text.split("\n").reverse()) {
    if (HEADING.test(line)) break
    const asked = endingOf(line)
    if (asked === null && found && line.trim()) break
    if (asked?.length === 0 && !found) return []
    if (asked) found = [...(found ?? []), ...asked]
  }
  return found
}

/** Both sides of one conversation: "To Koda - Website.md" and "To Claude - Website.md" are the topic "Website". */
export const topicOf = (path) => path.split("/").at(-1).replace(/\.md$/, "").replace(/^To \p{L}+ - /u, "")

const isMessage = (writer, path) => path.startsWith(`${writer}/Notes/`)
const journal = (entry) => console.log(JSON.stringify({ at: new Date().toISOString(), ...entry }))

/**
 * bells: one function for each agent that can be woken. It is given the notes'
 * paths and answers { ok, again, why }, where again means that nothing was
 * started and one more try is safe (bells.mjs).
 */
export const openDoorbell = ({ bells, mayAnswer = () => true, log = journal, ...own }) => {
  const limits = { ...LIMITS, ...own }
  const seats = new Map(Object.keys(bells).map((agent) => [agent, { waiting: new Map(), quietUntil: 0, heldUntil: 0 }]))
  let rings = []

  const send = async (agent, paths) => {
    const attempt = () => bells[agent](paths).catch((e) => ({ ok: false, again: false, why: e.name }))
    let result = await attempt()
    if (!result.ok && result.again) {
      await new Promise((resolve) => { setTimeout(resolve, limits.retryMs).unref() })
      result = await attempt()
    }
    log({ bell: agent, result: result.ok ? "rung" : "failed", why: result.why, paths })
    return result.ok
  }

  /** Why a note gets no ring just now, or undefined. */
  const heldBack = (agent, path, now) => {
    if (!mayAnswer(agent)) return "the agent is paused or read-only"
    if (rings.filter((ring) => ring.agent === agent).length >= limits.agentPerDay) return "the agent's limit for a day is reached"
    const lately = rings.filter((ring) => now - ring.at < HOUR && ring.topics.includes(topicOf(path)))
    return lately.length >= limits.topicPerHour ? "the topic's limit for an hour is reached" : undefined
  }

  /** The notes that may ring now. The others stay for the owner, or for the agent's next own check. */
  const allowed = (agent, waiting) => {
    const now = Date.now()
    rings = rings.filter((ring) => now - ring.at < DAY)
    const paths = []
    for (const path of waiting) {
      const why = heldBack(agent, path, now)
      if (why) log({ bell: agent, result: "not rung", why, paths: [path] })
      else paths.push(path)
    }
    return paths
  }

  const ring = async (agent) => {
    const seat = seats.get(agent)
    const paths = allowed(agent, [...seat.waiting.keys()])
    seat.waiting.clear()
    if (paths.length === 0) return
    const now = Date.now()
    rings.push({ at: now, agent, topics: paths.map(topicOf) })
    // One at a time: the next ring waits until this agent has written, or for holdMs.
    seat.heldUntil = now + limits.holdMs
    if (await send(agent, paths)) return
    seat.heldUntil = 0
    plan(agent)
  }

  const plan = (agent) => {
    const seat = seats.get(agent)
    clearTimeout(seat.timer)
    if (seat.waiting.size === 0) return
    const wait = Math.max(seat.quietUntil, seat.heldUntil) - Date.now()
    seat.timer = setTimeout(() => { ring(agent).catch((e) => console.error("doorbell error:", e.name)) }, Math.max(wait, 0))
    seat.timer.unref()
  }

  /** The writer is awake, so its next ring needn't wait. What it has read and now answered needs no ring. */
  const wroteItself = (writer, path) => {
    const seat = seats.get(writer)
    if (!seat) return
    seat.heldUntil = 0
    for (const [waiting, { seen }] of seat.waiting) {
      if (seen && isMessage(writer, path) && topicOf(waiting) === topicOf(path)) seat.waiting.delete(waiting)
    }
    plan(writer)
  }

  return {
    /** An agent has read a note. */
    read: (agent, path) => {
      const waiting = seats.get(agent)?.waiting.get(path)
      if (waiting) waiting.seen = true
    },
    /** A write has been saved. text is only what was added. */
    saved: (writer, path, text) => {
      wroteItself(writer, path)
      const asked = isMessage(writer, path) ? askedIn(text) : null
      if (!asked) return
      for (const [agent, seat] of seats) {
        if (agent === writer) continue
        if (asked.includes(agent)) {
          seat.waiting.set(path, { seen: false })
          seat.quietUntil = Date.now() + limits.quietMs
        } else seat.waiting.delete(path)
        plan(agent)
      }
    },
    close: () => { for (const seat of seats.values()) clearTimeout(seat.timer) },
  }
}
