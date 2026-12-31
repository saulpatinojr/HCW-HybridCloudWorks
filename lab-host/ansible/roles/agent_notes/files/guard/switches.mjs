// The owner's two switches for each agent: paused, and whether it may write.
// An agent that only reads (READERS) has the first one alone. Kept in one small
// file, so that a pause outlives a restart.
import { readFileSync } from "node:fs"
import { rename, writeFile } from "node:fs/promises"
import { AGENTS, READERS, UNNAMED } from "./agents.mjs"
import { isObject } from "./rules.mjs"

const NAMES = ["paused", "writes"]
const SWITCHES_OF = new Map([...AGENTS.map((agent) => [agent, NAMES]), ...READERS.map((agent) => [agent, ["paused"]])])
const forAll = (choose) => Object.fromEntries([
  ...AGENTS.map((agent) => [agent, choose(agent)]),
  ...READERS.map((agent) => [agent, { ...choose(agent), writes: false }]),
])
const allBooleans = (value) => isObject(value) && NAMES.every((name) => typeof value[name] === "boolean")

/**
 * The switches as the file holds them, or null for a file that isn't exactly
 * that. A reader is in the file only while it is paused, so a file from before
 * there were readers still counts, and an older guard can read this one unless
 * a reader is paused.
 */
export const parseSwitches = (text) => {
  let value
  try { value = JSON.parse(text) } catch { return null }
  if (!isObject(value) || !AGENTS.every((agent) => Object.hasOwn(value, agent))) return null
  if (!Object.entries(value).every(([agent, own]) => SWITCHES_OF.has(agent) && allBooleans(own))) return null
  return forAll((agent) => ({ paused: value[agent]?.paused ?? false, writes: value[agent]?.writes ?? false }))
}

/** Whether a request names one agent and only its switches, as true or false. */
export const isChange = (value) => {
  const { agent, ...wanted } = isObject(value) ? value : {}
  const names = Object.keys(wanted)
  const own = SWITCHES_OF.get(agent) ?? []
  return names.length > 0 && names.every((name) => own.includes(name) && typeof wanted[name] === "boolean")
}

// No file means that no switch was ever used. A file that can't be read or
// isn't exactly the switches means nobody knows what the owner chose, so
// both agents may only read until the owner sets the switches again (null).
const load = (file) => {
  const unused = forAll(() => ({ paused: false, writes: true }))
  if (!file) return unused
  try {
    return parseSwitches(readFileSync(file, "utf8"))
  } catch (e) {
    return e.code === "ENOENT" ? unused : null
  }
}

/** What the file holds: a reader only while it is paused (parseSwitches says why). */
const toKeep = (switches) => Object.fromEntries(Object.entries(switches).filter(([agent, { paused }]) => paused || !READERS.includes(agent)))

/**
 * With no file (a test, say) the switches last only as long as the guard.
 * hasReaders says whether the owner has let the readers in; until then the site
 * isn't told of them.
 */
export const openSwitches = (file, hasReaders = false) => {
  let now = load(file)
  let known = now !== null
  if (!known) {
    now = forAll(() => ({ paused: false, writes: false }))
    console.error("the switches could not be read, so both agents are read-only")
  }

  const save = async (next) => {
    if (!file) return
    await writeFile(`${file}.new`, JSON.stringify(toKeep(next)), { mode: 0o600 })
    await rename(`${file}.new`, file)
  }

  const change = async (agent, wanted) => {
    const was = now[agent]
    // What the owner takes away stops at once, saved or not. What they give
    // back waits for a save that works.
    now = { ...now, [agent]: { paused: was.paused || wanted.paused === true, writes: was.writes && wanted.writes !== false } }
    const next = { ...now, [agent]: { ...was, ...wanted } }
    await save(next)
    now = next
    known = true
  }

  // One change at a time, so that one can't overwrite another's.
  let last = Promise.resolve()
  return {
    /**
     * The site has no switches of its own. A sign-in with no name could be any
     * agent that signs in, so it stops while one of them is paused.
     */
    of: (caller) => {
      if (caller === UNNAMED) return { paused: ["Claude", ...READERS].some((agent) => now[agent].paused), writes: false }
      return now[caller] ?? { paused: false, writes: true }
    },
    state: () => ({
      switchesKnown: known,
      agents: Object.fromEntries(Object.entries(now).filter(([agent]) => hasReaders || !READERS.includes(agent))),
    }),
    set: ({ agent, ...wanted }) => {
      const run = last.then(() => change(agent, wanted))
      last = run.catch(() => {})
      return run
    },
  }
}
