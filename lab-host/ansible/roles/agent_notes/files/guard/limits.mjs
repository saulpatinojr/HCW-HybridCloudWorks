// How often the doorbell may ring, and what it does with a note over a limit.
import { topicOf } from "./message.mjs"

const HOUR = 3_600_000
const DAY = 24 * HOUR
export const LIMITS = { quietMs: 20_000, holdMs: 600_000, retryMs: 30_000, topicPerHour: 6, agentPerDay: 20 }

export const openLimits = ({ mayAnswer, log, topicPerHour, agentPerDay }) => {
  let rings = []

  /** Why a note gets no ring just now, or undefined. */
  const heldBack = (agent, path, now) => {
    if (!mayAnswer(agent)) return "the agent is paused or read-only"
    if (rings.filter((ring) => ring.agent === agent).length >= agentPerDay) return "the agent's limit for a day is reached"
    const lately = rings.filter((ring) => now - ring.at < HOUR && ring.topics.includes(topicOf(path)))
    return lately.length >= topicPerHour ? "the topic's limit for an hour is reached" : undefined
  }

  return {
    /** Whether this note may ring now. The log says why one may not. */
    allow: (agent, path) => {
      const now = Date.now()
      rings = rings.filter((ring) => now - ring.at < DAY)
      const why = heldBack(agent, path, now)
      if (why) log({ bell: agent, result: "not rung", why, paths: [path] })
      return !why
    },
    /** One ring counts once for the agent, and once for each topic in it. */
    count: (agent, paths) => rings.push({ at: Date.now(), agent, topics: paths.map(topicOf) }),
  }
}
