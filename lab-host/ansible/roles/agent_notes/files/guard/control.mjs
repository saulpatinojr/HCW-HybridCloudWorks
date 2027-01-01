// /control: what the owner's admin portal sees and sets.
import { Answer, readJson, same } from "./answers.mjs"
import { SITE } from "./rules.mjs"
import { isChange } from "./switches.mjs"

const setSwitches = async ({ switches, log }, req) => {
  const change = await readJson(req)
  if (!isChange(change)) throw new Answer(400, { error: 'send {"agent":"Koda"}, "Claude" or "Gemini", with paused, writes or both as true or false' })
  // An agent that hasn't been let in has no switches yet, so none is kept for it.
  if (!Object.hasOwn(switches.state().agents, change.agent)) throw new Answer(400, { error: `${change.agent} has no key here yet` })
  try {
    await switches.set(change)
  } catch (e) {
    console.error("switches not saved:", e.code)
    throw new Answer(500, { error: "the switch was not saved. A pause or a stop holds until the guard restarts; anything else did not change" })
  }
  const { agent, ...wanted } = change
  log.add({ agent: SITE, outcome: "switched", target: agent, ...wanted })
}

// /control, for the site's key only. With no site key set it isn't there.
export const control = async (guard, req, bearer) => {
  const { keys: { siteKey }, writesOn, switches, startedAt, log } = guard
  if (!siteKey) throw new Answer(404, { error: "not found" })
  if (!bearer || !same(bearer, siteKey)) throw new Answer(401, { error: "this address needs the site's key" })
  if (req.method === "PUT") await setSwitches(guard, req)
  else if (req.method !== "GET") throw new Answer(405, { error: "method not allowed" })
  throw new Answer(200, { writes: writesOn, ...switches.state(), startedAt, recent: log.latestFirst() })
}
