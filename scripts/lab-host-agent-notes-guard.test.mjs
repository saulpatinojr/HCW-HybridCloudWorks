/**
 * The guard in front of the agents' notes (lab-host/ansible/roles/agent_notes)
 * is what keeps each agent in its own folder, so its rules are run here for
 * real, against a stand-in for the notes server.
 */
import { afterAll, test } from "vitest"
import assert from "node:assert/strict"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import http from "node:http"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createGuard } from "../lab-host/ansible/roles/agent_notes/files/guard/guard.mjs"
import { accessFor, checkCall, cleanPath } from "../lab-host/ansible/roles/agent_notes/files/guard/rules.mjs"
import { parseSwitches } from "../lab-host/ansible/roles/agent_notes/files/guard/switches.mjs"

const kodaKey = "k".repeat(64), ownerToken = "o".repeat(64), claudeJwt = "claude-oauth-token"
const listen = (s) => new Promise((r) => s.listen(0, "127.0.0.1", () => r(s.address().port)))
let seen
const vault = http.createServer(async (req, res) => {
  let body = ""
  for await (const c of req) body += c
  // The guard's own question, whether a sign-in is good, isn't a forwarded call.
  const known = [`Bearer ${ownerToken}`, `Bearer ${claudeJwt}`].includes(req.headers.authorization)
  if (body && JSON.parse(body).id === 0) return res.writeHead(known ? 200 : 401, { "www-authenticate": "Bearer resource_metadata=x" }).end()
  seen = { url: req.url, method: req.method, headers: req.headers, body: body && JSON.parse(body) }
  if (!req.headers.authorization) return res.writeHead(401, { "www-authenticate": "Bearer resource_metadata=x" }).end()
  res.writeHead(200, { "content-type": "text/event-stream", "mcp-session-id": "s1" })
  res.write("event: message\n"); res.end('data: {"ok":true}\n\n')
})
const vaultPort = await listen(vault)
const guard = createGuard({ kodaKey, ownerToken, upstream: `http://127.0.0.1:${vaultPort}`, writesOn: true })
const port = await listen(guard)
afterAll(() => { guard.close(); vault.close() })

const call = async (token, name, args, extra = {}) => {
  seen = undefined
  const res = await fetch(`http://127.0.0.1:${port}/mcp`, {
    method: "POST", headers: { "content-type": "application/json", ...(token && { authorization: `Bearer ${token}` }) },
    body: extra.raw ?? JSON.stringify({ jsonrpc: "2.0", id: 7, method: "tools/call", params: { name, arguments: args } }),
  })
  const text = await res.text()
  return { status: res.status, text, headers: res.headers, forwarded: seen }
}
const refused = (r) => { assert.equal(r.forwarded, undefined, "must not reach the vault"); assert.match(r.text, /"isError":true/) }

test("Koda's key is swapped, and its author is set from the key", async () => {
  const r = await call(kodaKey, "vault_write_note", { path: "Koda/Log/2027-01-05 0930 Site.md", body: "Done", properties: { agent: "Claude", Agent: "x", project: "HCW" } })
  assert.equal(r.forwarded.headers.authorization, `Bearer ${ownerToken}`)
  assert.deepEqual(r.forwarded.body.params.arguments.properties, { project: "HCW", agent: "Koda" })
  assert.equal(r.headers.get("mcp-session-id"), "s1")
  assert.match(r.text, /data: \{"ok":true\}/)
})
test("Claude's sign-in passes through unchanged", async () => {
  const r = await call(claudeJwt, "vault_write_note", { path: "Claude/Now.md", body: "x", overwrite: true })
  assert.equal(r.forwarded.headers.authorization, `Bearer ${claudeJwt}`)
  assert.equal(r.forwarded.body.params.arguments.properties.agent, "Claude")
})
test("neither can write in the other's folder or the shared pages", async () => {
  refused(await call(kodaKey, "vault_write_note", { path: "Claude/Now.md", body: "x", overwrite: true }))
  refused(await call(claudeJwt, "vault_patch_note", { path: "Koda/Now.md", operation: "append", content: "x" }))
  for (const path of ["From Owner/Direction.md", "Home.md", "Rules.md", "History.md", "Kodax/Now.md", "koda/Now.md"]) refused(await call(kodaKey, "vault_write_note", { path, body: "x" }))
})
test("history can be added to, never changed", async () => {
  const log = "Koda/Log/2027-01-05 0930 Site.md"
  refused(await call(kodaKey, "vault_write_note", { path: log, body: "x", overwrite: true }))
  refused(await call(kodaKey, "vault_write_note", { path: log, body: "x", overwrite: "true" }))
  refused(await call(kodaKey, "vault_replace_in_note", { path: log, old_text: "a", new_text: "b" }))
  refused(await call(claudeJwt, "vault_update_properties", { path: "Decisions/2027-01-05 Host.md", properties: { a: 1 } }))
  assert.ok((await call(claudeJwt, "vault_write_note", { path: "Decisions/2027-01-05 Host.md", body: "x" })).forwarded)
})
test("delete, move, file, memory, task and unknown tools are refused", async () => {
  for (const t of ["vault_delete_note", "vault_move_note", "vault_delete_span", "vault_write_file", "vault_get_upload_link", "vault_update_memory", "vault_create_task", "vault_new_thing", "VAULT_DELETE_NOTE", "__proto__", undefined]) {
    refused(await call(kodaKey, t, { path: "Koda/Now.md" }))
  }
})
test("read-only is the default: reads work, every write is refused", async () => {
  const ro = createGuard({ kodaKey, ownerToken, upstream: `http://127.0.0.1:${vaultPort}` })
  const roPort = await listen(ro)
  const send = async (name, args) => {
    seen = undefined
    const res = await fetch(`http://127.0.0.1:${roPort}/mcp`, { method: "POST", headers: { authorization: `Bearer ${kodaKey}`, "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }) })
    return { text: await res.text(), forwarded: seen }
  }
  assert.ok((await send("vault_read_note", { path: "From Owner/Direction.md" })).forwarded)
  for (const t of ["vault_write_note", "vault_patch_note", "vault_delete_note"]) refused(await send(t, { path: "Koda/Now.md", body: "x" }))
  ro.close()
})
test("tricky paths are refused", () => {
  for (const p of ["Koda/../Claude/Now.md", "/Koda/Now.md", "./Koda/Now.md", "Koda//Now.md", "Koda\\Now.md", "Koda/Notes/.x.md", "Koda/Notes/a\u0000.md", "Koda/Notes/\u200b.x.md", "Koda /Now.md", "Koda/Notes/x.txt", "Koda/Notes/ .md", "Koda/Notes/e\u0301.md", ["Koda/Now.md"], undefined]) assert.equal(cleanPath(p), null, String(p))
  assert.equal(cleanPath("Koda/Notes/Año nuevo (v2).md"), "Koda/Notes/Año nuevo (v2).md")
  assert.equal(accessFor("Koda", "Koda/Other.md"), null)
})
test("things that look like keys are not saved", () => {
  for (const s of ["ghp_" + "a".repeat(36), "AKIA" + "A".repeat(16), "hcwk_abcdefgh123", "-----BEGIN RSA PRIVATE KEY-----"]) assert.ok(checkCall("Koda", "vault_write_note", { path: "Koda/Notes/a.md", body: `x ${s}` }).refuse)
})
test("no token reaches the sign-in answer, and the owner token is refused", async () => {
  const none = await call(undefined, "vault_read_note", { path: "Home.md" })
  assert.equal(none.status, 401); assert.match(none.headers.get("www-authenticate"), /resource_metadata/); assert.equal(none.forwarded.body, "")
  const owner = await call(ownerToken, "vault_read_note", { path: "Home.md" })
  assert.equal(owner.status, 401); assert.equal(owner.forwarded, undefined)
})
test("batches, bad JSON, big bodies and other addresses are refused", async () => {
  assert.equal((await call(kodaKey, "", {}, { raw: '[{"jsonrpc":"2.0"}]' })).status, 400)
  assert.equal((await call(kodaKey, "", {}, { raw: "{" })).status, 400)
  assert.equal((await call(kodaKey, "", {}, { raw: JSON.stringify({ a: "x".repeat(1100000) }) })).status, 413)
  for (const p of ["/mcp/", "/MCP", "/setup", "/mcp%2f"]) assert.equal((await fetch(`http://127.0.0.1:${port}${p}`)).status, 404)
})
test("duplicate JSON fields can't smuggle a second path", async () => {
  const r = await call(kodaKey, "", {}, { raw: '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"vault_write_note","arguments":{"path":"Claude/Now.md","body":"x","path":"Koda/Notes/a.md"}}}' })
  assert.equal(r.forwarded.body.params.arguments.path, "Koda/Notes/a.md")
})

// ── The site's key and the switches ─────────────────────────────────────────
const siteKey = "s".repeat(64)
const folder = mkdtempSync(join(tmpdir(), "agent-notes-guard-"))
afterAll(() => rmSync(folder, { recursive: true, force: true }))
let files = 0
/** A guard of its own, with the site's key unless the test says otherwise. */
const withSite = async (options, run) => {
  const switchesFile = options.switchesFile ?? join(folder, `switches-${files++}.json`)
  const own = createGuard({ kodaKey, ownerToken, siteKey, upstream: `http://127.0.0.1:${vaultPort}`, writesOn: true, switchesFile, ...options })
  const base = `http://127.0.0.1:${await listen(own)}`
  const auth = (token) => ({ "content-type": "application/json", ...(token && { authorization: `Bearer ${token}` }) })
  const rpc = async (token, message) => {
    seen = undefined
    const res = await fetch(`${base}/mcp`, { method: "POST", headers: auth(token), body: JSON.stringify({ jsonrpc: "2.0", id: 1, ...message }) })
    return { status: res.status, text: await res.text(), forwarded: seen }
  }
  const tool = (token, name, args) => rpc(token, { method: "tools/call", params: { name, arguments: args } })
  const control = async (token, change) => {
    const res = await fetch(`${base}/control`, change === undefined ? { headers: auth(token) } : { method: "PUT", headers: auth(token), body: typeof change === "string" ? change : JSON.stringify(change) })
    return { status: res.status, body: await res.json() }
  }
  try { await run({ base, auth, rpc, tool, control, switchesFile }) } finally { own.close() }
}
const note = { path: "Koda/Notes/a.md", body: "x" }

test("without a site key the site has no way in", async () => {
  await withSite({ siteKey: "" }, async ({ control, tool }) => {
    assert.equal((await control(siteKey)).status, 404)
    assert.equal((await control(siteKey, { agent: "Koda", paused: true })).status, 404)
    // An unknown key is passed on as it came, for the vault server to refuse.
    assert.equal((await tool(siteKey, "vault_read_note", { path: "Home.md" })).forwarded.headers.authorization, `Bearer ${siteKey}`)
  })
})
test("only the site's key opens /control", async () => {
  await withSite({}, async ({ base, control }) => {
    for (const token of [undefined, kodaKey, claudeJwt, ownerToken]) {
      assert.equal((await control(token)).status, 401)
      assert.equal((await control(token, { agent: "Koda", paused: false })).status, 401)
    }
    assert.deepEqual((await control(siteKey)).body.agents, { Koda: { paused: false, writes: true }, Claude: { paused: false, writes: true } })
    for (const path of ["/control/", "/CONTROL", "/control?x=1"]) assert.equal((await fetch(base + path, { headers: { authorization: `Bearer ${siteKey}` } })).status, 404)
  })
})
test("the site reads everything and writes only in From Owner/", async () => {
  await withSite({}, async ({ tool }) => {
    const read = await tool(siteKey, "vault_read_note", { path: "Koda/Now.md" })
    assert.equal(read.forwarded.headers.authorization, `Bearer ${ownerToken}`)
    const write = await tool(siteKey, "vault_write_note", { path: "From Owner/Direction.md", body: "Do this", overwrite: true, properties: { agent: "Koda", type: "direction" } })
    assert.deepEqual(write.forwarded.body.params.arguments.properties, { type: "direction", via: "Admin portal" })
    for (const path of ["Koda/Now.md", "Claude/Notes/a.md", "Decisions/a.md", "Projects/a.md", "Rules.md", "Site/Now.md", "From Owner", "From Owner/../Rules.md"]) refused(await tool(siteKey, "vault_write_note", { path, body: "x" }))
    refused(await tool(siteKey, "vault_delete_note", { path: "From Owner/Direction.md" }))
  })
  await withSite({ writesOn: false }, async ({ tool }) => refused(await tool(siteKey, "vault_write_note", { path: "From Owner/a.md", body: "x" })))
})
test("an agent can't claim that its note came through the portal", async () => {
  await withSite({}, async ({ tool }) => {
    const r = await tool(kodaKey, "vault_write_note", { ...note, properties: { via: "Admin portal", Via: "x" } })
    assert.deepEqual(r.forwarded.body.params.arguments.properties, { agent: "Koda" })
  })
})
test("a paused agent can connect but neither read nor write, and the other one goes on", async () => {
  await withSite({}, async ({ base, auth, rpc, tool, control }) => {
    assert.equal((await control(siteKey, { agent: "Koda", paused: true })).body.agents.Koda.paused, true)
    for (const [name, args] of [["vault_read_note", { path: "Home.md" }], ["vault_search", { query: "x" }], ["vault_write_note", note]]) {
      const r = await tool(kodaKey, name, args)
      refused(r); assert.match(r.text, /The owner has paused this agent/)
    }
    for (const method of ["resources/read", "prompts/get", "anything/else"]) {
      const r = await rpc(kodaKey, { method })
      assert.equal(r.forwarded, undefined); assert.match(r.text, /The owner has paused this agent/)
    }
    assert.ok((await rpc(kodaKey, { method: "initialize" })).forwarded)
    assert.ok((await rpc(kodaKey, { method: "tools/list" })).forwarded)
    assert.equal((await fetch(`${base}/mcp`, { headers: auth(kodaKey) })).status, 405)
    assert.ok((await tool(claudeJwt, "vault_write_note", { path: "Claude/Now.md", body: "x" })).forwarded)
    await control(siteKey, { agent: "Koda", paused: false })
    assert.ok((await tool(kodaKey, "vault_write_note", note)).forwarded)
  })
})
test("the writing switch stops one agent's writing and can't pass the playbook's setting", async () => {
  await withSite({}, async ({ tool, control }) => {
    await control(siteKey, { agent: "Koda", writes: false })
    refused(await tool(kodaKey, "vault_write_note", note))
    assert.ok((await tool(kodaKey, "vault_read_note", { path: "Home.md" })).forwarded)
    assert.ok((await tool(claudeJwt, "vault_write_note", { path: "Claude/Now.md", body: "x" })).forwarded)
  })
  await withSite({ writesOn: false }, async ({ tool, control }) => {
    const { body } = await control(siteKey, { agent: "Koda", writes: true })
    assert.equal(body.writes, false)
    refused(await tool(kodaKey, "vault_write_note", note))
  })
})
test("a switch outlives a restart", async () => {
  const switchesFile = join(folder, "kept.json")
  await withSite({ switchesFile }, async ({ control }) => {
    // At once, so that one change can't overwrite the other's.
    await Promise.all([control(siteKey, { agent: "Koda", paused: true }), control(siteKey, { agent: "Claude", writes: false })])
  })
  assert.deepEqual(parseSwitches(readFileSync(switchesFile, "utf8")), { Koda: { paused: true, writes: true }, Claude: { paused: false, writes: false }, Gemini: { paused: false, writes: false } })
  await withSite({ switchesFile }, async ({ tool }) => refused(await tool(kodaKey, "vault_read_note", { path: "Home.md" })))
})
test("a switches file that can't be trusted makes both agents read-only until it is set again", async () => {
  const good = { paused: false, writes: true }
  for (const text of ["", "{", "[]", "{}", JSON.stringify({ Koda: good }), JSON.stringify({ Koda: good, Claude: { paused: "no", writes: true } }), JSON.stringify({ Koda: good, Claude: good, Other: good })]) {
    const switchesFile = join(folder, `bad-${files++}.json`)
    writeFileSync(switchesFile, text)
    await withSite({ switchesFile }, async ({ tool, control }) => {
      assert.equal((await control(siteKey)).body.switchesKnown, false)
      refused(await tool(kodaKey, "vault_write_note", note))
      assert.ok((await tool(kodaKey, "vault_read_note", { path: "Home.md" })).forwarded)
      const { body } = await control(siteKey, { agent: "Koda", writes: true })
      assert.deepEqual([body.switchesKnown, body.agents.Koda.writes, body.agents.Claude.writes], [true, true, false])
    })
  }
})
test("a pause that can't be saved still holds, and nothing given back is applied", async () => {
  await withSite({ switchesFile: join(folder, "no-such-folder", "switches.json") }, async ({ tool, control }) => {
    assert.equal((await control(siteKey, { agent: "Koda", paused: true })).status, 500)
    refused(await tool(kodaKey, "vault_read_note", { path: "Home.md" }))
    assert.equal((await control(siteKey, { agent: "Koda", paused: false })).status, 500)
    assert.equal((await control(siteKey)).body.agents.Koda.paused, true)
  })
})
test("a change that isn't exactly a switch is refused", async () => {
  await withSite({}, async ({ base, auth, control }) => {
    for (const change of ["{", [], {}, { agent: "Koda" }, { agent: "Site", paused: true }, { agent: "__proto__", paused: true }, { agent: "Koda", paused: "true" }, { agent: "Koda", master: true }, { agent: "Koda", paused: true, x: 1 }]) assert.equal((await control(siteKey, change)).status, 400, JSON.stringify(change))
    assert.equal((await fetch(`${base}/control`, { method: "POST", headers: auth(siteKey), body: "{}" })).status, 405)
  })
})
test("/control shows the last writes and refusals, newest first, and no note's text", async () => {
  await withSite({}, async ({ tool, control }) => {
    await tool(kodaKey, "vault_write_note", { ...note, body: "private words" })
    refused(await tool(kodaKey, "vault_write_note", { path: "Rules.md", body: "private words" }))
    for (let i = 0; i < 60; i++) await control(siteKey, { agent: "Claude", paused: false })
    await tool(kodaKey, "vault_delete_note", { path: "Koda/Now.md" })
    const { body } = await control(siteKey)
    assert.equal(body.recent.length, 50)
    assert.deepEqual([body.recent[0].agent, body.recent[0].tool, body.recent[0].outcome], ["Koda", "vault_delete_note", "refused"])
    assert.doesNotMatch(JSON.stringify(body), /private words/)
  })
})
test("no two keys may be the same", () => {
  assert.throws(() => createGuard({ kodaKey, ownerToken, siteKey: kodaKey, upstream: "http://127.0.0.1:1" }), /different/)
  assert.throws(() => createGuard({ kodaKey, ownerToken, siteKey: "short", upstream: "http://127.0.0.1:1" }), /32/)
})
test("a request held open across a pause is refused when it ends", async () => {
  await withSite({}, async ({ base, auth, control }) => {
    seen = undefined
    const text = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "vault_write_note", arguments: note } })
    const answer = new Promise((resolve, reject) => {
      const req = http.request(`${base}/mcp`, { method: "POST", headers: { ...auth(kodaKey), "content-length": text.length } }, async (res) => {
        let body = ""
        for await (const chunk of res) body += chunk
        resolve(body)
      })
      req.on("error", reject)
      req.write(text.slice(0, 20))
      setTimeout(async () => { await control(siteKey, { agent: "Koda", paused: true }); req.end(text.slice(20)) }, 50)
    })
    assert.match(await answer, /The owner has paused this agent/)
    assert.equal(seen, undefined)
  })
})
test("a stranger is never logged as Claude and learns nothing about the switches", async () => {
  await withSite({ writesOn: false }, async ({ base, auth, tool, rpc, control }) => {
    await control(siteKey, { agent: "Claude", paused: true })
    const before = (await control(siteKey)).body.recent.length
    for (const r of [await tool("made-up", "vault_write_note", note), await tool("made-up", "vault_read_note", { path: "Home.md" }), await rpc("made-up", { method: "anything" })]) {
      assert.equal(r.status, 401); assert.equal(r.forwarded, undefined); assert.doesNotMatch(r.text, /paused|read-only/)
    }
    const stream = await fetch(`${base}/mcp`, { headers: auth("made-up") })
    assert.equal(stream.status, 401); assert.match(stream.headers.get("www-authenticate"), /resource_metadata/)
    assert.equal((await control(siteKey)).body.recent.length, before)
    assert.match((await tool(claudeJwt, "vault_read_note", { path: "Home.md" })).text, /paused/)
  })
})
