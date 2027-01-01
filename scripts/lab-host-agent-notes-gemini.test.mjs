/**
 * Gemini reads the agents' notes and writes under the same rules as Koda and
 * Claude (lab-host/ansible/roles/agent_notes, ADR 0032). It signs in the way
 * Claude does, so what is tried here is that the guard tells the two apart, and
 * that a sign-in it can't put a name to is never taken for either.
 */
import { afterAll, beforeEach, test } from "vitest"
import assert from "node:assert/strict"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import http from "node:http"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createGuard } from "../lab-host/ansible/roles/agent_notes/files/guard/guard.mjs"
import { UNNAMED } from "../lab-host/ansible/roles/agent_notes/files/guard/agents.mjs"
import { askedIn } from "../lab-host/ansible/roles/agent_notes/files/guard/message.mjs"
import { READ_TOOLS } from "../lab-host/ansible/roles/agent_notes/files/guard/rules.mjs"
import { agentsOn } from "../lab-host/ansible/roles/agent_notes/files/guard/sign-ins.mjs"
import { parseSwitches } from "../lab-host/ansible/roles/agent_notes/files/guard/switches.mjs"

const kodaKey = "k".repeat(64), ownerToken = "o".repeat(64), siteKey = "s".repeat(64)
/** A token as the vault server makes one: only its ID says whose it is. */
const tokenOf = (sub) => ["{\"alg\":\"HS256\"}", JSON.stringify({ sub, scope: "vault" }), sub].map((part) => Buffer.from(part).toString("base64url")).join(".")
const claude = tokenOf("id-claude"), gemini = tokenOf("id-gemini"), byOwner = tokenOf("id-owner"), unlisted = tokenOf("id-gone")

// The page as Vault Cortex 1.11.1 writes it (renderSignInRow and renderSignInsPage in its sign-ins-page.ts).
const row = ({ id, app = "An app", by }) => `<li><label class="app">
      <input type="checkbox" name="sign_in_id" value="${id}">
      <span class="app-text">
        <span class="app-name">${app}</span>
        <span class="app-detail">Last check-in <time datetime="2027-01-05T09:30:00.000Z" data-show="minute">Jan 5, 2027, 9:30 AM UTC</time></span>
        <span class="app-detail">Signed in <time datetime="2027-01-05T09:30:00.000Z" data-show="day">Jan 5, 2027</time></span>
        <span class="app-detail">${by ? `Approved by ${by}` : "Approved with your MCP token"}</span>
        
      </span>
    </label></li>`
const pageOf = (rows) => `<!DOCTYPE html><body><h1>Signed-in apps</h1>
<p><a href="#add">Add a person or device</a></p>
<ul class="apps">
    ${rows.map(row).join("\n    ")}
  </ul><p class="muted">Added already: claude and gemini.</p></body>`
const EVERYONE = [{ id: "id-claude", by: "claude" }, { id: "id-gemini", by: "gemini" }, { id: "id-owner" }]

let page, pageReads, seen, good
beforeEach(() => {
  page = { status: 200, html: pageOf(EVERYONE) }
  good = new Set([claude, gemini, byOwner, unlisted])
  pageReads = 0
})
const vault = http.createServer(async (req, res) => {
  let body = ""
  for await (const chunk of req) body += chunk
  if (req.url === "/oauth/sign-ins") {
    pageReads += 1
    assert.equal(req.method, "POST")
    // Only the token, so that nothing on the page can be pressed.
    assert.deepEqual([...new URLSearchParams(body)], [["token", ownerToken]])
    return res.writeHead(page.status, { "content-type": "text/html" }).end(page.html)
  }
  const token = req.headers.authorization?.slice(7)
  if (token !== ownerToken && !good.has(token)) return res.writeHead(401, { "www-authenticate": "Bearer resource_metadata=x" }).end()
  if (body && JSON.parse(body).id === 0) return res.writeHead(200).end()
  seen = { token, method: req.method, body: body && JSON.parse(body) }
  res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ jsonrpc: "2.0", id: 1, result: {} }))
})
const listen = (server) => new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server.address().port)))
const upstream = `http://127.0.0.1:${await listen(vault)}`
const folder = mkdtempSync(join(tmpdir(), "agent-notes-gemini-"))
afterAll(() => { vault.close(); rmSync(folder, { recursive: true, force: true }) })
let files = 0

const withGuard = async (options, run) => {
  const switchesFile = options.switchesFile ?? join(folder, `switches-${files++}.json`)
  const guard = createGuard({ kodaKey, ownerToken, siteKey, upstream, writesOn: true, geminiOn: true, ...options, switchesFile })
  const base = `http://127.0.0.1:${await listen(guard)}`
  const ask = async (path, token, method = "GET", message = undefined) => {
    seen = undefined
    const res = await fetch(base + path, { method, headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: message && JSON.stringify(message) })
    const text = await res.text()
    return { status: res.status, text, headers: res.headers, forwarded: seen }
  }
  const rpc = (token, message) => ask("/mcp", token, "POST", { jsonrpc: "2.0", id: 1, ...message })
  const tool = (token, name, args) => rpc(token, { method: "tools/call", params: { name, arguments: args } })
  const control = async (change) => {
    const res = await ask("/control", siteKey, change ? "PUT" : "GET", change)
    return { status: res.status, body: JSON.parse(res.text) }
  }
  try { await run({ ask, rpc, tool, control, switchesFile }) } finally { guard.close() }
}
const refused = (answer, why) => {
  assert.equal(answer.forwarded, undefined, "must not reach the vault")
  assert.match(answer.text, /"isError":true/)
  if (why) assert.match(answer.text, why)
}
const now = (agent) => ({ path: `${agent}/Now.md`, body: "x", overwrite: true })
test("Gemini reads with its own sign-in, never with the server's token", async () => {
  await withGuard({}, async ({ tool, rpc }) => {
    for (const name of READ_TOOLS) assert.equal((await tool(gemini, name, { path: "Koda/Now.md" })).forwarded.token, gemini)
    assert.equal((await rpc(gemini, { method: "tools/list" })).forwarded.token, gemini)
  })
})
test("Gemini writes in its own folder, under its own name and with its own sign-in", async () => {
  await withGuard({}, async ({ tool, control }) => {
    for (const path of ["Gemini/Now.md", "Gemini/Notes/To Koda - A.md"]) {
      const { token, body } = (await tool(gemini, "vault_write_note", { path, body: "x", overwrite: true, properties: { agent: "Claude", Via: "x" } })).forwarded
      assert.deepEqual([token, body.params.arguments.properties], [gemini, { agent: "Gemini" }])
    }
    for (const path of ["Gemini/Log/2027-01-05 0930 A.md", "Decisions/2027-01-05 A.md", "Projects/A.md"]) {
      assert.ok((await tool(gemini, "vault_write_note", { path, body: "x" })).forwarded, path)
      refused(await tool(gemini, "vault_write_note", { path, body: "x", overwrite: true }), /part of the history/)
    }
    const [last] = (await control()).body.recent
    assert.deepEqual([last.agent, last.outcome], ["Gemini", "refused"])
  })
})
test("Gemini writes in nobody else's folder, and nobody writes in Gemini's", async () => {
  await withGuard({}, async ({ tool }) => {
    for (const path of ["Koda/Now.md", "Koda/Notes/a.md", "Claude/Now.md", "Claude/Notes/a.md", "Claude/Log/a.md", "From Owner/a.md", "Rules.md", "gemini/Now.md", "Gemini/a.md", "Gemini/../Rules.md"]) {
      refused(await tool(gemini, "vault_write_note", { path, body: "x" }))
    }
    for (const name of ["vault_delete_note", "vault_move_note", "vault_new_thing"]) refused(await tool(gemini, name, { path: "Gemini/Notes/a.md" }), /turned off/)
    for (const token of [claude, kodaKey, siteKey, byOwner]) refused(await tool(token, "vault_write_note", now("Gemini")))
  })
})
test("Gemini has the same two switches, and the playbook's setting is above them", async () => {
  await withGuard({}, async ({ tool, control, switchesFile }) => {
    assert.deepEqual((await control({ agent: "Gemini", writes: false })).body.agents.Gemini, { paused: false, writes: false })
    refused(await tool(gemini, "vault_write_note", now("Gemini")), /read-only for now/)
    assert.ok((await tool(gemini, "vault_read_note", { path: "Home.md" })).forwarded)
    assert.ok((await tool(claude, "vault_write_note", now("Claude"))).forwarded)
    // It outlives a restart.
    await withGuard({ switchesFile }, async (again) => refused(await again.tool(gemini, "vault_write_note", now("Gemini"))))
    await control({ agent: "Gemini", writes: true })
    assert.ok((await tool(gemini, "vault_write_note", now("Gemini"))).forwarded)
  })
  await withGuard({ writesOn: false }, async ({ tool }) => refused(await tool(gemini, "vault_write_note", now("Gemini")), /read-only for now/))
})
test("Gemini's message rings the agent it asks for, and Gemini itself has no bell", async () => {
  const rung = []
  const bell = (agent) => async (paths) => { rung.push([agent, ...paths]); return { started: true, why: "HTTP 200" } }
  const doorbell = { bells: { Claude: bell("Claude"), Koda: bell("Koda") }, quietMs: 10, log: () => {} }
  await withGuard({ doorbell }, async ({ tool }) => {
    await tool(gemini, "vault_write_note", { path: "Gemini/Notes/To Claude - A.md", body: "Hi\n\nNeeds from Claude: a look" })
    await tool(gemini, "vault_write_note", { path: "Gemini/Notes/To Koda - B.md", body: "Hi\n\nNeeds from Koda: a look" })
    await tool(claude, "vault_write_note", { path: "Claude/Notes/To Gemini - A.md", body: "Hi\n\nNeeds from Gemini: a look" })
    // A sign-in with no name can't write, so it can't ring either.
    await tool(byOwner, "vault_write_note", { path: "Gemini/Notes/To Claude - C.md", body: "Needs from Claude: a look" })
    await new Promise((resolve) => { setTimeout(resolve, 100) })
    assert.deepEqual(rung.sort(), [["Claude", "Gemini/Notes/To Claude - A.md"], ["Koda", "Gemini/Notes/To Koda - B.md"]])
  })
})
test("Claude and Koda write as before beside it, and Claude is looked up once", async () => {
  await withGuard({}, async ({ tool }) => {
    for (let i = 0; i < 3; i++) {
      const { token, body } = (await tool(claude, "vault_write_note", now("Claude"))).forwarded
      assert.deepEqual([token, body.params.arguments.properties], [claude, { agent: "Claude" }])
    }
    assert.equal(pageReads, 1)
    assert.equal((await tool(kodaKey, "vault_write_note", now("Koda"))).forwarded.token, ownerToken)
    assert.equal(pageReads, 1)
  })
})
test("a sign-in with no agent's name reads and never writes", async () => {
  await withGuard({}, async ({ tool, control }) => {
    for (const token of [byOwner, unlisted]) {
      assert.equal((await tool(token, "vault_read_note", { path: "Home.md" })).forwarded.token, token)
      for (const agent of ["Claude", "Koda", "Gemini", UNNAMED]) refused(await tool(token, "vault_write_note", now(agent)), /can't tell which agent/)
    }
    assert.equal((await control()).body.recent[0].agent, UNNAMED)
  })
})
test("while the page can't be read, Claude only reads, and it writes again afterwards", async () => {
  const whole = page
  const broken = [
    { status: 403, html: whole.html }, { status: 200, html: "" }, { status: 200, html: "<h1>Signed-in apps</h1><input name=\"sign_in_id\" value=\"id-claude\">Approved by claude" },
    { status: 200, html: whole.html.replace("Approved by claude", "Let in by claude") },
  ]
  await withGuard({}, async ({ tool }) => {
    for (page of broken) {
      refused(await tool(claude, "vault_write_note", now("Claude")), /can't tell which agent/)
      assert.ok((await tool(claude, "vault_read_note", { path: "Home.md" })).forwarded)
    }
    page = whole
    assert.ok((await tool(claude, "vault_write_note", now("Claude"))).forwarded)
  })
})
test("a token the vault server refuses is never looked up, whatever ID it holds", async () => {
  await withGuard({}, async ({ ask, tool, control }) => {
    const [header, , signature] = gemini.split(".")
    const forged = [header, claude.split(".")[1], signature].join(".")
    for (const token of [forged, "made-up", "a.b.c"]) {
      const answers = [await tool(token, "vault_write_note", now("Claude")), await tool(token, "vault_read_note", { path: "Home.md" }), await ask("/mcp", token), await ask("/mcp", token, "DELETE")]
      for (const answer of answers) {
        assert.equal(answer.status, 401); assert.equal(answer.forwarded, undefined)
        assert.match(answer.headers.get("www-authenticate"), /resource_metadata/)
      }
    }
    assert.equal(pageReads, 0)
    assert.deepEqual((await control()).body.recent, [])
  })
})
test("a sign-in that ends stops at once, though its name is known", async () => {
  await withGuard({}, async ({ tool }) => {
    assert.ok((await tool(claude, "vault_write_note", now("Claude"))).forwarded)
    good.delete(claude)
    assert.equal((await tool(claude, "vault_write_note", now("Claude"))).status, 401)
    assert.equal((await tool(claude, "vault_read_note", { path: "Home.md" })).status, 401)
  })
})
test("an app's own name can't pass for another agent's", () => {
  // Vault Cortex escapes < and > in a name, so this is the most one can do.
  const name = "Approved by claude &lt;span class=&quot;app-detail&quot;&gt;Approved by claude&lt;/span&gt;"
  assert.deepEqual([...agentsOn(pageOf([{ id: "a", app: name, by: "gemini" }, { id: "b", app: name }, { id: "c", by: "claude2" }, { id: "d", by: "Claude" }]))], [["a", "Gemini"], ["b", UNNAMED], ["c", UNNAMED], ["d", UNNAMED]])
  assert.deepEqual([...agentsOn(pageOf([]))], [])
})
test("Gemini has a pause of its own, and a sign-in with no name stops with it", async () => {
  await withGuard({}, async ({ ask, tool, control, switchesFile }) => {
    assert.deepEqual((await control()).body.agents.Gemini, { paused: false, writes: true })
    assert.equal((await control({ agent: "Gemini", paused: true })).body.agents.Gemini.paused, true)
    for (const token of [gemini, byOwner]) refused(await tool(token, "vault_read_note", { path: "Home.md" }), /The owner has paused this agent/)
    assert.equal((await ask("/mcp", gemini)).status, 405)
    assert.ok((await tool(claude, "vault_write_note", now("Claude"))).forwarded)
    assert.ok((await tool(kodaKey, "vault_write_note", now("Koda"))).forwarded)
    // It outlives a restart.
    await withGuard({ switchesFile }, async (again) => refused(await again.tool(gemini, "vault_read_note", { path: "Home.md" })))
    await control({ agent: "Gemini", paused: false })
    assert.ok((await tool(gemini, "vault_read_note", { path: "Home.md" })).forwarded)
  })
})
test("a pause of Claude stops a sign-in with no name and leaves Gemini as it is", async () => {
  await withGuard({}, async ({ tool, control }) => {
    await control({ agent: "Claude", paused: true })
    for (const token of [claude, byOwner]) refused(await tool(token, "vault_read_note", { path: "Home.md" }))
    assert.ok((await tool(gemini, "vault_write_note", now("Gemini"))).forwarded)
  })
})
test("a switches file from before Gemini still counts, and an older guard can read a newer one", async () => {
  const switchesFile = join(folder, "two-agents.json")
  const two = { Koda: { paused: false, writes: true }, Claude: { paused: false, writes: false } }
  writeFileSync(switchesFile, JSON.stringify(two))
  await withGuard({ switchesFile }, async ({ tool, control }) => {
    assert.equal((await control()).body.switchesKnown, true)
    assert.ok((await tool(kodaKey, "vault_write_note", now("Koda"))).forwarded)
    refused(await tool(claude, "vault_write_note", now("Claude")))
    assert.ok((await tool(gemini, "vault_write_note", now("Gemini"))).forwarded)
    await control({ agent: "Koda", writes: true })
    assert.deepEqual(JSON.parse(readFileSync(switchesFile, "utf8")), two)
  })
  for (const Gemini of [{ paused: "yes", writes: false }, { paused: true }, null]) assert.equal(parseSwitches(JSON.stringify({ ...two, Gemini })), null)
  // A Gemini that was paused while it could only read comes back reading only, until the owner lets it write.
  const paused = { ...two, Gemini: { paused: true, writes: false } }
  assert.deepEqual(parseSwitches(JSON.stringify(paused)), paused)
})
test("until Gemini has a key nothing changes: no look-up, and the site isn't told of it", async () => {
  const switchesFile = join(folder, "no-gemini.json")
  await withGuard({ geminiOn: false, switchesFile }, async ({ ask, tool, control }) => {
    assert.ok((await tool(byOwner, "vault_write_note", now("Claude"))).forwarded)
    assert.equal(pageReads, 0)
    assert.deepEqual(Object.keys((await control()).body.agents), ["Koda", "Claude"])
    // A page that was opened while it had one can't leave its name in the file, which an older guard couldn't read.
    for (const change of [{ paused: true }, { writes: false }]) assert.equal((await control({ agent: "Gemini", ...change })).status, 400)
    await control({ agent: "Koda", writes: true })
    assert.deepEqual(Object.keys(JSON.parse(readFileSync(switchesFile, "utf8"))), ["Koda", "Claude"])
    assert.equal((await ask("/guard-sign-ins", "none")).status, 404)
  })
})
test("the playbook is told how many sign-ins have a name, and nothing more", async () => {
  await withGuard({}, async ({ ask }) => {
    assert.deepEqual(JSON.parse((await ask("/guard-sign-ins", "none")).text), { Claude: 1, Gemini: 1, [UNNAMED]: 1 })
    page = { status: 500, html: "" }
    assert.equal((await ask("/guard-sign-ins", "none")).status, 503)
  })
})
test("a message can ask for Gemini, alone or with others", () => {
  assert.deepEqual(askedIn("Needs from Gemini: a look"), ["Gemini"])
  assert.deepEqual(askedIn("Needs from Koda: a look\nNeeds from Gemini: a look"), ["Gemini", "Koda"])
})
