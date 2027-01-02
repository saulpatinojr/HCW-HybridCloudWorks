// How each agent is woken. A bell is a function: it is given the notes' paths
// and answers { started, again, why }. started is false only when the other
// side surely started nothing, because a second call would start a second run.
//
// Claude's is the API trigger of one of the owner's scheduled tasks:
// https://platform.claude.com/docs/en/api/claude-code/routines-fire
// Its key can start that one task and nothing else.
//
// Koda can't be called from outside, so Koda's is a mailbox (mailbox.mjs).
// Gemini can't be either, and it has no script that could ask, so it has none.
import { LIMITS } from "./limits.mjs"
import { openMailbox } from "./mailbox.mjs"

const CLAUDE_ADDRESS = /^https:\/\/api\.anthropic\.com\/v1\/claude_code\/routines\/trig_[A-Za-z0-9]+\/fire$/
const CLAUDE_KEY = /^sk-ant-[A-Za-z0-9_-]{40,}$/
const KODA_KEY = /^[A-Za-z0-9]{40,}$/
const NEVER_LEFT = new Set(["ENOTFOUND", "EAI_AGAIN", "ECONNREFUSED", "UND_ERR_CONNECT_TIMEOUT"])
const TRY_AGAIN = new Set([500, 503])
const MOST_PATHS = 50

export const claudeBell = ({ address, key, timeoutMs = 15_000 }) => async (paths) => {
  const notes = paths.slice(0, MOST_PATHS).map((path) => JSON.stringify(path)).join(", ")
  const more = paths.length > MOST_PATHS ? ` and ${paths.length - MOST_PATHS} more` : ""
  try {
    const res = await fetch(address, {
      method: "POST",
      // A redirect would carry the key to another address.
      redirect: "error",
      headers: {
        authorization: `Bearer ${key}`, "content-type": "application/json",
        "anthropic-version": "2023-06-01", "anthropic-beta": "experimental-cc-routine-2026-04-01",
      },
      body: JSON.stringify({ text: `Agent Vault doorbell. Notes that wait for you: ${notes}${more}` }),
      signal: AbortSignal.timeout(timeoutMs),
    })
    await res.body?.cancel()
    return { started: res.ok, again: TRY_AGAIN.has(res.status), why: `HTTP ${res.status}` }
  } catch (e) {
    const why = e.cause?.code ?? e.name
    return NEVER_LEFT.has(why) ? { started: false, again: true, why } : { started: "unsure", again: false, why }
  }
}

const claudeFrom = ({ CLAUDE_BELL_ADDRESS: address, CLAUDE_BELL_KEY: key }) => {
  if (!address && !key) return null
  if (CLAUDE_ADDRESS.test(address) && CLAUDE_KEY.test(key)) return claudeBell({ address, key })
  // The notes matter more than the bell, so the guard starts without it.
  console.error("Claude's bell is off: its address or its key is missing or not in the expected form")
  return null
}

const kodaFrom = ({ KODA_BELL_KEY: key }) => {
  if (!key) return null
  if (KODA_KEY.test(key)) return { mailboxes: { Koda: openMailbox("Koda") }, mailKey: key }
  console.error("Koda's bell is off: its key is not at least 40 letters and digits")
  return null
}

const numberFrom = (text, otherwise) => (/^\d{1,6}$/.test(text ?? "") ? Number(text) : otherwise)

/** What createGuard needs for the doorbell, or undefined while it is switched off or no bell has its keys. */
export const doorbellFrom = (env) => {
  if (env.DOORBELL !== "on") return undefined
  const claude = claudeFrom(env)
  const koda = kodaFrom(env)
  if (!claude && !koda) return undefined
  return {
    bells: claude ? { Claude: claude } : {},
    ...koda,
    quietMs: numberFrom(env.DOORBELL_QUIET_SECONDS, LIMITS.quietMs / 1000) * 1000,
    holdMs: numberFrom(env.DOORBELL_HOLD_SECONDS, LIMITS.holdMs / 1000) * 1000,
    topicPerHour: numberFrom(env.DOORBELL_TOPIC_PER_HOUR, LIMITS.topicPerHour),
    agentPerDay: numberFrom(env.DOORBELL_AGENT_PER_DAY, LIMITS.agentPerDay),
  }
}
