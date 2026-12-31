// Which agent a sign-in belongs to.
//
// Claude and Gemini both sign in with OAuth, and the token either of them then
// shows carries only the sign-in's ID. The vault server knows whose key
// approved each sign-in, and says so on the owner's page of signed-in apps. So
// the guard opens that page with the server token it already holds, and reads
// the ID and the name beside it.
//
// A token is looked up only after the vault server has accepted it (mcp.mjs),
// so what a stranger writes in one never decides anything. Whatever can't be
// read or has no name is UNNAMED: it may read and nothing else.
import { createHash } from "node:crypto"
import { UNNAMED } from "./agents.mjs"

// tasks/main.yml gives the vault server these names, in MEMBER_SECRETS.
const AGENT_OF = new Map([["claude", "Claude"], ["gemini", "Gemini"]])
const ASK_AGAIN_MS = 30_000
const MOST_KEPT = 500

// One sign-in on the page of Vault Cortex 1.11.1 (renderSignInRow in its
// sign-ins-page.ts). An app chooses its own name, but the server escapes < and
// >, so no name can add a row or a line to one.
const ROW = /<li><label class="app">\s*<input type="checkbox" name="sign_in_id" value="([^"<>]+)">([\s\S]*?)<\/label><\/li>/g
const APPROVED_BY = /<span class="app-detail">Approved by ([^<>]+)<\/span>/g
const APPROVED = /<span class="app-detail">Approved (?:by|with) /g
const HEADING = "<h1>Signed-in apps</h1>"

/** The agent of each sign-in on the page, by its ID. Throws when the page isn't the one the guard knows. */
export const agentsOn = (page) => {
  const rows = [...page.matchAll(ROW)]
  const known = page.includes(HEADING) && rows.length === page.split('name="sign_in_id"').length - 1
  if (!known || rows.some(([, , row]) => row.match(APPROVED)?.length !== 1)) throw new Error("the page of signed-in apps has another form")
  return new Map(rows.map(([, id, row]) => [id, AGENT_OF.get([...row.matchAll(APPROVED_BY)][0]?.[1]) ?? UNNAMED]))
}

/** The sign-in's ID in a token that the vault server has accepted, or undefined. */
const idIn = (token) => {
  try {
    return JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8")).sub
  } catch {
    return undefined
  }
}

export const openSignIns = ({ vault, ownerToken }) => {
  // By the token's hash, so that no token is kept. An agent never changes: a
  // sign-in that ends, or whose key is replaced, is refused by the vault server.
  const kept = new Map()
  const hashOf = (token) => createHash("sha256").update(token).digest("hex")
  const read = async () => agentsOn(await vault.signedInApps(ownerToken))

  return {
    /** The agent of a token seen before, or undefined. */
    known: (token) => {
      const found = kept.get(hashOf(token))
      return found && found.until > Date.now() ? found.agent : undefined
    },
    /** The agent of a token that the vault server has just accepted. */
    find: async (token) => {
      let agent
      try {
        agent = (await read()).get(idIn(token)) ?? UNNAMED
      } catch (e) {
        console.error("signed-in apps not read:", e.message)
        return UNNAMED
      }
      if (kept.size >= MOST_KEPT) kept.delete(kept.keys().next().value)
      kept.set(hashOf(token), { agent, until: agent === UNNAMED ? Date.now() + ASK_AGAIN_MS : Infinity })
      return agent
    },
    /** How many sign-ins each agent has, and how many have no name. Never an ID. */
    count: async () => {
      const agents = [...(await read()).values()]
      return Object.fromEntries([...AGENT_OF.values(), UNNAMED].map((name) => [name, agents.filter((agent) => agent === name).length]))
    },
  }
}
