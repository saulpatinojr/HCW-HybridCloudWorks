// /mcp: who is calling, what they may do, and then on to the vault server.
import { Answer, readJson, same } from "./answers.mjs"
import { listenerFor } from "./listen.mjs"
import { READ_TOOLS, SITE, checkCall, isObject } from "./rules.mjs"
import { passedOn } from "./vault-server.mjs"

const PAUSED = "The owner has paused this agent, so it can't read or write here for now. Don't look for another way. Tell the owner."
const WHILE_PAUSED = new Set(["initialize", "notifications/initialized", "notifications/cancelled", "ping", "tools/list"])

const answerTo = (message, answer) => new Answer(200, { jsonrpc: "2.0", id: message.id ?? null, ...answer })

/** Who a key belongs to. Any other bearer can only be Claude's sign-in, which the vault server checks. */
const callerOf = ({ keys, log }, bearer) => {
  if (same(bearer, keys.ownerToken)) {
    log.add({ agent: "unknown", outcome: "owner token refused" })
    throw new Answer(401, { error: "The owner token is not for agents." })
  }
  // Koda's script holds this one. It must not get as far as the vault server.
  if (keys.mailKey && same(bearer, keys.mailKey)) throw new Answer(401, { error: "This key only asks for mail." })
  if (same(bearer, keys.kodaKey)) return "Koda"
  return keys.siteKey && same(bearer, keys.siteKey) ? SITE : "Claude"
}

// Asked before anyone is logged as Claude or told anything, so a stranger
// can neither fill the log nor learn the switches.
const mustBeSignedIn = async ({ vault }, agent, req) => {
  const refused = agent === "Claude" ? await vault.refusedSignIn(req) : null
  if (refused) throw new Answer(refused.status, { error: "sign in first" }, refused.signInAt && { "www-authenticate": refused.signInAt })
}

/** The arguments to pass on for a tool call, checked and logged. Throws the refusal. */
const allowedArguments = ({ log, writesOn }, agent, message, { paused, writes }) => {
  const { name, arguments: args } = message.params ?? {}
  const result = paused ? { refuse: PAUSED } : checkCall(agent, name, args, writesOn && writes)
  if (paused || !READ_TOOLS.has(name)) {
    log.add({
      agent, tool: String(name).slice(0, 60), path: typeof args?.path === "string" ? args.path.slice(0, 300) : undefined,
      outcome: result.refuse ? "refused" : "sent", reason: result.refuse,
    })
  }
  if (result.refuse) throw answerTo(message, { result: { isError: true, content: [{ type: "text", text: result.refuse }] } })
  return result.args
}

const checkMessage = async (guard, agent, req) => {
  const { switches } = guard
  const message = await readJson(req)
  // One message per request, so every call is checked and logged by itself.
  if (!isObject(message)) throw new Answer(400, { error: "batches are not accepted" })
  const isCall = message.method === "tools/call"
  if (switches.of(agent).paused || (isCall && !READ_TOOLS.has(message.params?.name))) await mustBeSignedIn(guard, agent, req)

  // Read last, after every wait, so a request that was held open can't
  // carry the switches from before a pause.
  const own = switches.of(agent)
  if (isCall) message.params = { ...message.params, arguments: allowedArguments(guard, agent, message, own) }
  // A paused agent may still connect and see its tools, so that it can be told why.
  else if (own.paused && !WHILE_PAUSED.has(message.method)) throw answerTo(message, { error: { code: -32000, message: PAUSED } })
  return message
}

/** One request to /mcp, from anyone. */
export const mcp = async (guard, req, res, bearer) => {
  const { vault, switches, keys } = guard
  if (!["GET", "POST", "DELETE"].includes(req.method)) throw new Answer(405, { error: "method not allowed" })
  const headers = passedOn(req)
  // No token: let the vault server answer, since its 401 tells Claude where to sign in.
  if (!bearer) return vault.forward(req, res, { ...headers, "content-length": 0 })
  const agent = callerOf(guard, bearer)
  if (agent !== "Claude") headers.authorization = `Bearer ${keys.ownerToken}`

  if (req.method === "POST") {
    // Forward what was checked, never the original bytes.
    const message = await checkMessage(guard, agent, req)
    const body = Buffer.from(JSON.stringify(message))
    const listen = listenerFor(guard.doorbell, agent, message)
    if (listen) delete headers["accept-encoding"] // so that the answer can be read
    return vault.forward(req, res, { ...headers, "content-type": "application/json", "content-length": body.length }, body, listen)
  }
  // Ending a session is fine while paused; listening to one is not.
  if (req.method === "GET" && switches.of(agent).paused) {
    await mustBeSignedIn(guard, agent, req)
    throw new Answer(405, { error: PAUSED })
  }
  vault.forward(req, res, headers)
}
