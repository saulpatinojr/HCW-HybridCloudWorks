// The owner's two switches for each agent: paused, and whether it may write.
// Kept in one small file, so that a pause outlives a restart.
import { readFileSync } from "node:fs"
import { rename, writeFile } from "node:fs/promises"
import { isObject } from "./rules.mjs"

export const AGENTS = ["Koda", "Claude"]
const NAMES = ["paused", "writes"]
const forBoth = (choose) => Object.fromEntries(AGENTS.map((agent) => [agent, choose(agent)]))
const allBooleans = (value) => isObject(value) && NAMES.every((name) => typeof value[name] === "boolean")

/** The switches as the file holds them, or null for a file that isn't exactly that. */
export const parseSwitches = (text) => {
  let value
  try { value = JSON.parse(text) } catch { return null }
  if (!isObject(value) || Object.keys(value).length !== AGENTS.length) return null
  if (!AGENTS.every((agent) => Object.hasOwn(value, agent) && allBooleans(value[agent]))) return null
  return forBoth((agent) => ({ paused: value[agent].paused, writes: value[agent].writes }))
}

/** Whether a request names one agent and only its switches, as true or false. */
export const isChange = (value) => {
  const { agent, ...wanted } = isObject(value) ? value : {}
  const names = Object.keys(wanted)
  return AGENTS.includes(agent) && names.length > 0
    && names.every((name) => NAMES.includes(name) && typeof wanted[name] === "boolean")
}

// No file means that no switch was ever used. A file that can't be read or
// isn't exactly the switches means nobody knows what the owner chose, so
// both agents may only read until the owner sets the switches again (null).
const load = (file) => {
  const unused = forBoth(() => ({ paused: false, writes: true }))
  if (!file) return unused
  try {
    return parseSwitches(readFileSync(file, "utf8"))
  } catch (e) {
    return e.code === "ENOENT" ? unused : null
  }
}

/** With no file (a test, say) the switches last only as long as the guard. */
export const openSwitches = (file) => {
  let now = load(file)
  let known = now !== null
  if (!known) {
    now = forBoth(() => ({ paused: false, writes: false }))
    console.error("the switches could not be read, so both agents are read-only")
  }

  const save = async (next) => {
    if (!file) return
    await writeFile(`${file}.new`, JSON.stringify(next), { mode: 0o600 })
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
    /** The site has no switches of its own. */
    of: (caller) => now[caller] ?? { paused: false, writes: true },
    state: () => ({ switchesKnown: known, agents: now }),
    set: ({ agent, ...wanted }) => {
      const run = last.then(() => change(agent, wanted))
      last = run.catch(() => {})
      return run
    },
  }
}
