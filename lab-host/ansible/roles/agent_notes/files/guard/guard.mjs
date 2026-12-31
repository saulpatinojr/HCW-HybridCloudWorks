// Agent notes guard: the only way to /mcp. No dependencies. Runs on Node.js 26.
//
//   Koda   -> its own key      -> swapped here for the vault server's token
//   Claude -> OAuth sign-in    -> passed on, checked by the vault server
//   Gemini -> OAuth sign-in    -> the same; off until the owner gives it a key
//   Site   -> the site's key   -> swapped like Koda's; off while no key is set
//
// It adds what the vault server (Vault Cortex 1.11.1) cannot do itself: limit
// which folder each agent may write to. Anything not listed below is refused,
// so a tool added by an update stays off until it is reviewed here. Those rules
// are in rules.mjs. Gemini only reads. Which of the two a sign-in belongs to is
// found in sign-ins.mjs, and one that can't be told apart only reads as well.
//
// The site (the owner's admin portal) also gets /control: the state, the last
// writes, and a switch per agent to pause it or stop only its writing. The
// switches (switches.mjs) can only take away. Whether anyone may write at all is WRITES,
// which the playbook sets, and nothing here changes it.
//
// The doorbell (doorbell.mjs) wakes an agent when the other has left it a
// message. It is off until the owner gives it a key (bells.mjs), and then
// it only listens to the answers that pass through here. Koda's script asks at
// /mail whether something waits (mailbox.mjs).

import http from "node:http"
import { writeSync } from "node:fs"
import { activity } from "./activity.mjs"
import { Answer, send } from "./answers.mjs"
import { doorbellFrom } from "./bells.mjs"
import { control } from "./control.mjs"
import { openDoorbell } from "./doorbell.mjs"
import { mail } from "./mailbox.mjs"
import { mcp } from "./mcp.mjs"
import { openSignIns } from "./sign-ins.mjs"
import { openSwitches } from "./switches.mjs"
import { vaultServer } from "./vault-server.mjs"

const checkKeys = (keys) => {
  for (const [name, value] of Object.entries(keys)) {
    if (!value || value.length < 32) throw new Error(`${name} must have at least 32 characters`)
  }
  if (new Set(Object.values(keys)).size !== Object.keys(keys).length) throw new Error("every key must be different")
}

/** How many sign-ins each agent has, for the playbook. Caddy doesn't pass this address on. */
const countSignIns = async ({ signIns }) => {
  if (!signIns) throw new Answer(404, { error: "not found" })
  const count = await signIns.count().catch((e) => {
    console.error("signed-in apps not read:", e.message)
    throw new Answer(503, { error: "the vault server's page of signed-in apps could not be read" })
  })
  throw new Answer(200, count)
}

const route = async (guard, req, res) => {
  const bearer = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization ?? "")?.[1]
  if (req.url === "/guard-health") throw new Answer(200, { ok: true })
  if (req.url === "/guard-sign-ins") return countSignIns(guard)
  if (req.url === "/control") return control(guard, req, bearer)
  if (req.url === "/mail") return mail(guard, req, bearer)
  if (req.url.split("?")[0] === "/mcp") return mcp(guard, req, res, bearer)
  throw new Answer(404, { error: "not found" })
}

export const createGuard = ({ kodaKey, ownerToken, siteKey, upstream, auditFile, switchesFile, writesOn = false, geminiOn = false, doorbell }) => {
  const { mailKey, ...bells } = doorbell ?? {}
  const keys = { kodaKey, ownerToken, ...(siteKey && { siteKey }), ...(mailKey && { mailKey }) }
  checkKeys(keys)
  const vault = vaultServer(upstream)
  const guard = {
    keys, writesOn, startedAt: new Date().toISOString(), vault,
    switches: openSwitches(switchesFile, geminiOn), log: activity(auditFile),
    ...(geminiOn && { signIns: openSignIns({ vault, ownerToken }) }),
  }
  if (doorbell) {
    // An agent that can't answer isn't woken.
    const mayAnswer = (agent) => writesOn && !guard.switches.of(agent).paused && guard.switches.of(agent).writes
    guard.doorbell = openDoorbell({ mayAnswer, ...bells })
  }
  const server = http.createServer({ requestTimeout: 60_000 }, (req, res) => {
    route(guard, req, res).catch((e) => {
      if (e instanceof Answer) return send(res, e)
      console.error("guard error:", e.message)
      send(res, { status: 500, body: { error: "guard error" } })
    })
  })
  server.on("close", () => guard.doorbell?.close())
  return server
}

// A Node.js too old for the flag below would start nothing and end with exit 0.
// scripts/entrypoint-form.test.mjs holds this block to the repository's copy.
if (typeof import.meta.main !== 'boolean') {
  const tooOld = `This Node.js (${process.version}) is too old to run this script: it needs Node.js 26.13 or newer. Nothing was run.\n`;
  // writeSync(2, ...) waits until the message is written; process.stderr.write can be cut off by process.exit.
  try {
    writeSync(2, tooOld);
  } catch {
    process.stderr.write(tooOld);
  }
  process.exit(1);
}
if (import.meta.main) {
  const { KODA_KEY, MCP_AUTH_TOKEN, SITE_KEY, UPSTREAM = "http://hcw-agent-notes-server:8000", AUDIT_FILE, SWITCHES_FILE, WRITES, GEMINI } = process.env
  const writesOn = WRITES === "on" // anything else means read-only
  const geminiOn = GEMINI === "on" // anything else means that it has no key yet
  const doorbell = doorbellFrom(process.env)
  const server = createGuard({
    kodaKey: KODA_KEY, ownerToken: MCP_AUTH_TOKEN, siteKey: SITE_KEY, upstream: UPSTREAM,
    auditFile: AUDIT_FILE, switchesFile: SWITCHES_FILE, writesOn, geminiOn, doorbell,
  })
  server.listen(8080, () => console.log(`guard ready, writing is ${writesOn ? "on" : "off"}${geminiOn ? ", Gemini may read" : ""}${doorbell ? ", the doorbell is on" : ""}`))
  for (const signal of ["SIGTERM", "SIGINT"]) process.on(signal, () => server.close(() => process.exit(0)))
}
