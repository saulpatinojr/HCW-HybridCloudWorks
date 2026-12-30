// What makes a note a message, who it asks, and which conversation it is in.
import { AGENTS } from "./switches.mjs"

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

/** Only a writer's own Notes/ folder holds messages. */
export const isMessage = (writer, path) => path.startsWith(`${writer}/Notes/`)
