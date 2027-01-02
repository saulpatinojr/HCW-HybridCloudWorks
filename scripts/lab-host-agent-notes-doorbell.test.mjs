/**
 * The doorbell of the agents' notes (lab-host/ansible/roles/agent_notes): it
 * wakes an agent when another one has left it a message. Run here for real,
 * against stand-ins for the notes server and for the address that is called.
 */
import { afterAll, test } from "vitest"
import assert from "node:assert/strict"
import http from "node:http"
import { claudeBell, doorbellFrom } from "../lab-host/ansible/roles/agent_notes/files/guard/bells.mjs"
import { openDoorbell } from "../lab-host/ansible/roles/agent_notes/files/guard/doorbell.mjs"
import { createGuard } from "../lab-host/ansible/roles/agent_notes/files/guard/guard.mjs"
import { openMailbox } from "../lab-host/ansible/roles/agent_notes/files/guard/mailbox.mjs"
import { askedIn, topicOf } from "../lab-host/ansible/roles/agent_notes/files/guard/message.mjs"

const listen = (server) => new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server.address().port)))
const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms) })
const FROM_KODA = "Koda/Notes/To Claude - Website.md"
const FROM_CLAUDE = "Claude/Notes/To Koda - Website.md"
const FOR_KODA = "## 2027-01-05 09:32 Central\n\nPrivate words.\n\nNeeds from Koda: an answer.\n"
const FOR_CLAUDE = "## 2027-01-05 09:30 Central\n\nPrivate words.\n\nNeeds from Claude: an answer.\n"

// ── What a message asks for ─────────────────────────────────────────────────
test("the last line of a message says who it asks", () => {
  for (const [text, asked] of [
    ["Hi\n\nNeeds from Claude: an answer", ["Claude"]],
    ["Hi\r\n\r\n**Needs from Koda:** an answer\r\n\r\n", ["Koda"]],
    ["- needs from Claude Duet: an answer", ["Claude"]],
    ["Needs from Koda and Claude: both", ["Koda", "Claude"]],
    ["Needs from Claude: these\n\n1. one\n2. two", ["Claude"]],
    ["Needs from Koda: a\nNeeds from Claude: b", ["Claude", "Koda"]],
    ["Needs from Saul: a yes", []],
    ["Needs from Claude: nothing.", []],
    ["Needs from Claude: nothing for now", []],
    ["Needs from Claude: x\n\nClosed", []],
    ["Closed.", []],
    ["## Old\n\nNeeds from Claude: x\n\n## New\n\nNeeds from Saul: y", []],
    ["## Old\n\nNeeds from Claude: x\n\n## New\n\nNo ending here", null],
    ["I wrote what it needs from Claude: later", null],
    ["Closed tasks are listed below", null],
    ["> Needs from Claude: a quote", null],
    ["Closed - thanks", []],
    ["Needs from Claude: run this\n\n```\n# a comment\nneeds from koda: x\n```", ["Claude"]],
    ["", null],
  ]) assert.deepEqual(askedIn(text), asked, text)
})
test("a very long note is read at once", () => {
  const started = Date.now()
  assert.deepEqual(askedIn("Needs from Koda and Claude:\n".repeat(35_000)), ["Koda", "Claude"])
  assert.ok(Date.now() - started < 1_000)
})
test("both sides of a conversation are one topic", () => {
  assert.equal(topicOf(FROM_KODA), "Website")
  assert.equal(topicOf(FROM_CLAUDE), "Website")
  assert.equal(topicOf("Koda/Notes/Ideas.md"), "Ideas")
})

// ── When it rings ───────────────────────────────────────────────────────────
const opened = []
afterAll(() => { for (const doorbell of opened) doorbell.close() })
const open = (settings = {}) => {
  const rung = [], log = []
  const bell = (agent) => async (paths) => { rung.push([agent, ...paths]); return { started: true, why: "HTTP 200" } }
  const doorbell = openDoorbell({ bells: { Claude: bell("Claude") }, quietMs: 20, holdMs: 5_000, retryMs: 10, log: (entry) => log.push(entry), ...settings })
  opened.push(doorbell)
  return { doorbell, rung, log }
}

test("one ring for several saves, with the paths and nothing else", async () => {
  const { doorbell, rung, log } = open()
  doorbell.saved("Koda", FROM_KODA, FOR_CLAUDE)
  doorbell.saved("Koda", FROM_KODA, FOR_CLAUDE)
  doorbell.saved("Koda", "Koda/Notes/To Claude - Other.md", FOR_CLAUDE)
  await pause(80)
  assert.deepEqual(rung, [["Claude", FROM_KODA, "Koda/Notes/To Claude - Other.md"]])
  assert.equal(log[0].result, "rung")
  assert.doesNotMatch(JSON.stringify(log), /Private words/)
})
test("it never rings the writer, an agent with no bell, or for a note that is no message", async () => {
  const { doorbell, rung } = open()
  doorbell.saved("Claude", FROM_CLAUDE, "Needs from Claude: x")
  doorbell.saved("Claude", FROM_CLAUDE, "Needs from Koda: x")
  doorbell.saved("Koda", "Koda/Now.md", FOR_CLAUDE)
  doorbell.saved("Koda", "Decisions/2027-01-05 Host.md", FOR_CLAUDE)
  doorbell.saved("Site", "From Owner/Direction.md", FOR_CLAUDE)
  doorbell.saved("Koda", FROM_KODA, "a typo put right")
  await pause(80)
  assert.deepEqual(rung, [])
})
test("a message that is closed before the ring takes the ring back, and a small fix doesn't", async () => {
  const { doorbell, rung } = open()
  doorbell.saved("Koda", FROM_KODA, FOR_CLAUDE)
  doorbell.saved("Koda", FROM_KODA, "Closed")
  doorbell.saved("Koda", "Koda/Notes/b.md", FOR_CLAUDE)
  doorbell.saved("Koda", "Koda/Notes/b.md", "a typo put right")
  await pause(80)
  assert.deepEqual(rung, [["Claude", "Koda/Notes/b.md"]])
})
test("the next ring waits until the agent has written, or for the hold", async () => {
  const { doorbell, rung } = open()
  doorbell.saved("Koda", FROM_KODA, FOR_CLAUDE)
  await pause(60)
  doorbell.saved("Koda", "Koda/Notes/b.md", FOR_CLAUDE)
  await pause(60)
  assert.equal(rung.length, 1)
  doorbell.saved("Claude", "Claude/Now.md", "")
  await pause(60)
  assert.equal(rung.length, 2)

  const short = open({ holdMs: 100 })
  short.doorbell.saved("Koda", FROM_KODA, FOR_CLAUDE)
  await pause(50)
  short.doorbell.saved("Koda", FROM_KODA, FOR_CLAUDE)
  await pause(200)
  assert.equal(short.rung.length, 2)
})
test("a message that was read and then answered needs no ring; one that wasn't read still does", async () => {
  const { doorbell, rung } = open()
  doorbell.saved("Koda", FROM_KODA, FOR_CLAUDE)
  doorbell.read("Claude", FROM_KODA)
  doorbell.saved("Claude", FROM_CLAUDE, "Closed")
  await pause(60)
  assert.deepEqual(rung, [])
  doorbell.saved("Koda", FROM_KODA, FOR_CLAUDE)
  doorbell.saved("Claude", FROM_CLAUDE, "Closed")
  await pause(60)
  assert.equal(rung.length, 1)
})
test("a topic and an agent each have a limit, and the log says which stopped it", async () => {
  const topic = open({ holdMs: 0, topicPerHour: 2 })
  for (let i = 0; i < 4; i++) {
    topic.doorbell.saved("Koda", FROM_KODA, FOR_CLAUDE)
    await pause(50)
  }
  assert.equal(topic.rung.length, 2)
  assert.deepEqual(topic.log.map(({ result }) => result), ["rung", "rung", "not rung", "not rung"])
  assert.match(topic.log[3].why, /topic's limit/)
  topic.doorbell.saved("Koda", "Koda/Notes/To Claude - Other.md", FOR_CLAUDE)
  await pause(50)
  assert.equal(topic.rung.length, 3)

  const day = open({ holdMs: 0, agentPerDay: 1 })
  for (const path of [FROM_KODA, "Koda/Notes/b.md"]) {
    day.doorbell.saved("Koda", path, FOR_CLAUDE)
    await pause(50)
  }
  assert.equal(day.rung.length, 1)
  assert.match(day.log[1].why, /limit for a day/)
})
test("each writer has its own rings for a day, so one can't use up another's", async () => {
  const { doorbell, rung, log } = open({ holdMs: 0, agentPerDay: 1 })
  for (const path of ["Gemini/Notes/a.md", "Gemini/Notes/b.md", FROM_KODA, "Koda/Notes/b.md"]) {
    doorbell.saved(path.split("/")[0], path, FOR_CLAUDE)
    await pause(50)
  }
  assert.deepEqual(rung, [["Claude", "Gemini/Notes/a.md"], ["Claude", FROM_KODA]])
  assert.deepEqual(log.map(({ result }) => result), ["rung", "not rung", "rung", "not rung"])
  // One ring for both counts for both.
  const both = open({ holdMs: 0, agentPerDay: 1 })
  both.doorbell.saved("Gemini", "Gemini/Notes/a.md", FOR_CLAUDE)
  both.doorbell.saved("Koda", FROM_KODA, FOR_CLAUDE)
  await pause(50)
  both.doorbell.saved("Gemini", "Gemini/Notes/b.md", FOR_CLAUDE)
  both.doorbell.saved("Koda", "Koda/Notes/b.md", FOR_CLAUDE)
  await pause(50)
  assert.deepEqual(both.rung, [["Claude", "Gemini/Notes/a.md", FROM_KODA]])
})
test("an answer to one agent leaves another's read message about the same topic waiting", async () => {
  const fromGemini = "Gemini/Notes/To Claude - Website.md"
  for (const [answer, left] of [
    ["Claude/Notes/To Koda - Website.md", [fromGemini]],
    ["Claude/Notes/To Gemini - Website.md", [FROM_KODA]],
    ["Claude/Notes/Website.md", []],
  ]) {
    const { doorbell, rung } = open({ holdMs: 60 })
    doorbell.saved("Koda", FROM_KODA, FOR_CLAUDE)
    doorbell.saved("Gemini", fromGemini, FOR_CLAUDE)
    doorbell.read("Claude", FROM_KODA)
    doorbell.read("Claude", fromGemini)
    doorbell.saved("Claude", answer, "Closed")
    await pause(150)
    assert.deepEqual(rung.flatMap(([, ...paths]) => paths), left, answer)
  }
})
test("an agent that may not answer isn't woken", async () => {
  const { doorbell, rung, log } = open({ mayAnswer: () => false })
  doorbell.saved("Koda", FROM_KODA, FOR_CLAUDE)
  await pause(60)
  assert.deepEqual(rung, [])
  assert.match(log[0].why, /paused/)
})
test("one more try when nothing was started, none when that isn't sure", async () => {
  for (const [answer, tries] of [[{ started: false, again: true, why: "HTTP 503" }, 2], [{ started: "unsure", again: false, why: "TimeoutError" }, 1]]) {
    let count = 0
    const { doorbell, log } = open({ bells: { Claude: async () => { count++; return answer } } })
    doorbell.saved("Koda", FROM_KODA, FOR_CLAUDE)
    await pause(100)
    assert.equal(count, tries)
    assert.deepEqual(log.map(({ result, why }) => [result, why]), Array(tries).fill(["failed", answer.why]))
  }
  const broken = open({ bells: { Claude: async () => { throw new TypeError("private") } } })
  broken.doorbell.saved("Koda", FROM_KODA, FOR_CLAUDE)
  await pause(60)
  assert.deepEqual([broken.log[0].result, broken.log[0].why], ["failed", "TypeError"])
})

test("no second ring while one is under way, and the second try looks again first", async () => {
  const answers = [{ started: false, again: true, why: "HTTP 503" }, { started: true, why: "HTTP 200" }]
  const tries = []
  let now = 0, most = 0
  const bell = async (paths) => {
    tries.push(paths)
    most = Math.max(most, ++now)
    await pause(30)
    now--
    return answers[Math.min(tries.length, answers.length) - 1]
  }
  const { doorbell } = open({ bells: { Claude: bell }, retryMs: 60, quietMs: 5 })
  doorbell.saved("Koda", FROM_KODA, FOR_CLAUDE)
  await pause(20)
  doorbell.saved("Claude", "Claude/Now.md", "")
  doorbell.saved("Koda", "Koda/Notes/b.md", FOR_CLAUDE)
  doorbell.saved("Koda", FROM_KODA, "Closed")
  await pause(250)
  assert.equal(most, 1)
  assert.deepEqual(tries, [[FROM_KODA], ["Koda/Notes/b.md"]])
})
test("a pause before the second try stops it", async () => {
  let may = true, count = 0
  const { doorbell, log } = open({ mayAnswer: () => may, retryMs: 50, bells: { Claude: async () => { count++; may = false; return { started: false, again: true, why: "HTTP 503" } } } })
  doorbell.saved("Koda", FROM_KODA, FOR_CLAUDE)
  await pause(150)
  assert.equal(count, 1)
  assert.equal(log.at(-1).result, "not rung")
})
test("when it isn't sure whether a run started, the next ring still waits", async () => {
  let count = 0
  const { doorbell } = open({ bells: { Claude: async () => { count++; return { started: "unsure", again: false, why: "TimeoutError" } } } })
  doorbell.saved("Koda", FROM_KODA, FOR_CLAUDE)
  await pause(50)
  doorbell.saved("Koda", "Koda/Notes/b.md", FOR_CLAUDE)
  await pause(80)
  assert.equal(count, 1)
})
test("a message the agent has opened rings only if it is still unanswered after the hold", async () => {
  const { doorbell, rung } = open({ holdMs: 120 })
  doorbell.saved("Koda", FROM_KODA, FOR_CLAUDE)
  doorbell.read("Claude", FROM_KODA)
  doorbell.saved("Claude", "Claude/Now.md", "")
  await pause(70)
  assert.equal(rung.length, 0)
  await pause(120)
  assert.equal(rung.length, 1)
})

// ── Claude's bell ───────────────────────────────────────────────────────────
const KEY = `sk-ant-${"x".repeat(50)}`
const calls = []
let answerWith = { status: 200, headers: {} }
const claude = http.createServer(async (req, res) => {
  let body = ""
  for await (const chunk of req) body += chunk
  calls.push({ url: req.url, headers: req.headers, body: JSON.parse(body) })
  res.writeHead(answerWith.status, answerWith.headers).end("{}")
})
const claudeAt = `http://127.0.0.1:${await listen(claude)}`
afterAll(() => claude.close())

test("Claude's bell sends the key, the paths and no more", async () => {
  const ring = claudeBell({ address: `${claudeAt}/fire`, key: KEY })
  assert.deepEqual(await ring([FROM_KODA]), { started: true, again: false, why: "HTTP 200" })
  const { headers, body } = calls.at(-1)
  assert.equal(headers.authorization, `Bearer ${KEY}`)
  assert.equal(headers["anthropic-version"], "2023-06-01")
  assert.deepEqual(body, { text: `Agent Vault doorbell. Notes that wait for you: "${FROM_KODA}"` })
})
test("Claude's bell says how many notes its list leaves out", async () => {
  await claudeBell({ address: `${claudeAt}/fire`, key: KEY })(Array.from({ length: 53 }, (_, i) => `Koda/Notes/${i}.md`))
  assert.match(calls.at(-1).body.text, /"Koda\/Notes\/49\.md" and 3 more$/)
})
test("Claude's bell says when another try is safe, and never follows a redirect with the key", async () => {
  const ring = claudeBell({ address: `${claudeAt}/fire`, key: KEY })
  for (const [status, again] of [[400, false], [401, false], [429, false], [500, true], [503, true]]) {
    answerWith = { status, headers: {} }
    assert.deepEqual(await ring([FROM_KODA]), { started: false, again, why: `HTTP ${status}` })
  }
  answerWith = { status: 307, headers: { location: `${claudeAt}/elsewhere` } }
  const before = calls.length
  const redirected = await ring([FROM_KODA])
  assert.deepEqual([redirected.started, redirected.again, calls.length], ["unsure", false, before + 1])
  answerWith = { status: 200, headers: {} }

  const gone = http.createServer()
  const port = await listen(gone)
  await new Promise((resolve) => { gone.close(resolve) })
  assert.deepEqual(await claudeBell({ address: `http://127.0.0.1:${port}`, key: KEY })([FROM_KODA]), { started: false, again: true, why: "ECONNREFUSED" })
})
test("a bell that doesn't answer is given up on, once", async () => {
  const silent = http.createServer(() => {})
  const port = await listen(silent)
  assert.deepEqual(await claudeBell({ address: `http://127.0.0.1:${port}`, key: KEY, timeoutMs: 50 })([FROM_KODA]), { started: "unsure", again: false, why: "TimeoutError" })
  silent.closeAllConnections(); silent.close()
})
test("the doorbell is off unless it is switched on and has a whole key", () => {
  const address = "https://api.anthropic.com/v1/claude_code/routines/trig_0000000000/fire"
  const good = { DOORBELL: "on", CLAUDE_BELL_ADDRESS: address, CLAUDE_BELL_KEY: KEY }
  for (const env of [
    {}, { DOORBELL: "on", CLAUDE_BELL_ADDRESS: "", CLAUDE_BELL_KEY: "" }, { ...good, DOORBELL: "off" }, { ...good, CLAUDE_BELL_KEY: "" },
    { ...good, CLAUDE_BELL_ADDRESS: "" }, { ...good, CLAUDE_BELL_KEY: "short" }, { ...good, CLAUDE_BELL_ADDRESS: address.replace("api.anthropic.com", "api.anthropic.com.example.com") },
    { ...good, CLAUDE_BELL_ADDRESS: address.replace("https", "http") }, { ...good, CLAUDE_BELL_ADDRESS: `${address}?x=1` },
  ]) assert.equal(doorbellFrom(env), undefined, JSON.stringify(Object.keys(env)))
  const usual = doorbellFrom(good)
  assert.deepEqual([Object.keys(usual.bells), usual.quietMs, usual.holdMs, usual.topicPerHour, usual.agentPerDay], [["Claude"], 20_000, 600_000, 6, 20])
  const own = doorbellFrom({ ...good, DOORBELL_QUIET_SECONDS: "5", DOORBELL_HOLD_SECONDS: "60", DOORBELL_TOPIC_PER_HOUR: "0", DOORBELL_AGENT_PER_DAY: "many" })
  assert.deepEqual([own.quietMs, own.holdMs, own.topicPerHour, own.agentPerDay], [5_000, 60_000, 0, 20])
})

// ── Koda's bell, which is asked for ─────────────────────────────────────────
const openForKoda = (settings = {}) => open({ bells: {}, mailboxes: { Koda: openMailbox("Koda") }, ...settings })

test("Koda's script hears yes from the ring until Koda has opened the message, and never its path or text", async () => {
  const { doorbell, log } = openForKoda()
  assert.deepEqual(doorbell.mailFor("Koda"), { mail: "no", ring: 0 })
  doorbell.saved("Claude", FROM_CLAUDE, FOR_KODA)
  assert.equal(doorbell.mailFor("Koda").mail, "no")
  await pause(60)
  const first = doorbell.mailFor("Koda")
  assert.deepEqual([first.mail, Object.keys(first)], ["yes", ["mail", "ring"]])
  assert.deepEqual(doorbell.mailFor("Koda"), first)
  assert.deepEqual([log[0].bell, log[0].result], ["Koda", "rung"])
  doorbell.read("Claude", FROM_CLAUDE)
  assert.equal(doorbell.mailFor("Koda").mail, "yes")
  doorbell.read("Koda", FROM_CLAUDE)
  assert.deepEqual(doorbell.mailFor("Koda"), { mail: "no", ring: first.ring })
})
test("a new ring has a new number, even when no look came between the two", async () => {
  const { doorbell } = openForKoda({ quietMs: 5 })
  doorbell.saved("Claude", FROM_CLAUDE, FOR_KODA)
  await pause(40)
  const first = doorbell.mailFor("Koda")
  doorbell.read("Koda", FROM_CLAUDE)
  doorbell.saved("Koda", FROM_KODA, "Needs from Claude: x")
  doorbell.saved("Claude", FROM_CLAUDE, FOR_KODA)
  await pause(40)
  const second = doorbell.mailFor("Koda")
  assert.equal(second.mail, "yes")
  assert.ok(second.ring > first.ring)
})
test("an answer, or a message that is closed, takes the yes back; other conversations keep it", async () => {
  const other = "Claude/Notes/To Koda - Other.md"
  const { doorbell } = openForKoda()
  doorbell.saved("Claude", FROM_CLAUDE, FOR_KODA)
  doorbell.saved("Claude", other, FOR_KODA)
  await pause(60)
  doorbell.saved("Koda", "Koda/Now.md", "")
  doorbell.saved("Koda", FROM_KODA, "Closed")
  assert.equal(doorbell.mailFor("Koda").mail, "yes")
  doorbell.saved("Claude", other, "Closed")
  assert.equal(doorbell.mailFor("Koda").mail, "no")
})
test("Koda's answer to one agent keeps the yes for another's message about the same topic", async () => {
  const fromGemini = "Gemini/Notes/To Koda - Website.md"
  for (const [first, second] of [["To Claude", "To Gemini"], ["To Gemini", "To Claude"], ["To claude", "To gemini"]]) {
    const { doorbell } = openForKoda()
    doorbell.saved("Claude", FROM_CLAUDE, FOR_KODA)
    doorbell.saved("Gemini", fromGemini, FOR_KODA)
    await pause(60)
    doorbell.saved("Koda", `Koda/Notes/${first} - Website.md`, "Closed")
    assert.equal(doorbell.mailFor("Koda").mail, "yes", first)
    doorbell.saved("Koda", `Koda/Notes/${second} - Website.md`, "Closed")
    assert.equal(doorbell.mailFor("Koda").mail, "no", second)
  }
  // A name that isn't an agent's answers everyone, as before.
  for (const name of ["Website", "To Saul - Website"]) {
    const { doorbell } = openForKoda()
    doorbell.saved("Claude", FROM_CLAUDE, FOR_KODA)
    doorbell.saved("Gemini", fromGemini, FOR_KODA)
    await pause(60)
    doorbell.saved("Koda", `Koda/Notes/${name}.md`, "Closed")
    assert.equal(doorbell.mailFor("Koda").mail, "no", name)
  }
})
test("Koda's bell keeps the limits, and says no while Koda may not answer", async () => {
  let may = true
  const { doorbell, log } = openForKoda({ mayAnswer: () => may, holdMs: 0, topicPerHour: 1 })
  doorbell.saved("Claude", FROM_CLAUDE, FOR_KODA)
  await pause(50)
  may = false
  assert.equal(doorbell.mailFor("Koda").mail, "no")
  may = true
  assert.equal(doorbell.mailFor("Koda").mail, "yes")
  doorbell.read("Koda", FROM_CLAUDE)
  doorbell.saved("Claude", FROM_CLAUDE, FOR_KODA)
  await pause(50)
  assert.equal(doorbell.mailFor("Koda").mail, "no")
  assert.match(log.at(-1).why, /topic's limit/)
})
test("Koda's bell works without Claude's, and only with a whole key", () => {
  const good = { DOORBELL: "on", KODA_BELL_KEY: "m".repeat(48) }
  const own = doorbellFrom(good)
  assert.deepEqual([Object.keys(own.bells), Object.keys(own.mailboxes), own.mailKey], [[], ["Koda"], good.KODA_BELL_KEY])
  for (const env of [{ ...good, DOORBELL: "off" }, { ...good, KODA_BELL_KEY: "" }, { ...good, KODA_BELL_KEY: "short" }, { ...good, KODA_BELL_KEY: `${"m".repeat(48)}:` }]) {
    assert.equal(doorbellFrom(env), undefined)
  }
})

// ── Through the guard ───────────────────────────────────────────────────────
const kodaKey = "k".repeat(64), ownerToken = "o".repeat(64), siteKey = "s".repeat(64), mailKey = "m".repeat(64)
let vaultSays
const vault = http.createServer(async (req, res) => {
  let body = ""
  for await (const chunk of req) body += chunk
  const { id } = JSON.parse(body)
  vaultSays(res, id, req)
})
const vaultPort = await listen(vault)
afterAll(() => vault.close())
const asStream = (result) => (res, id) => res.writeHead(200, { "content-type": "text/event-stream" }).end(`event: message\ndata: ${JSON.stringify({ jsonrpc: "2.0", id, result })}\n\n`)
const asLateStream = (result) => (res, id) => res.writeHead(200, { "content-type": "text/event-stream" }).end(`id: 1\ndata: \n\nevent: message\ndata: ${JSON.stringify({ jsonrpc: "2.0", id, result })}\n\n`)
const asJson = (result) => (res, id) => res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ jsonrpc: "2.0", id, result }))
const saved = { content: [{ type: "text", text: "Wrote it" }] }

const withGuard = async (options, run) => {
  const rung = []
  const bells = { Claude: async (paths) => { rung.push(...paths); return { started: true, why: "HTTP 200" } } }
  const guard = createGuard({ kodaKey, ownerToken, siteKey, upstream: `http://127.0.0.1:${vaultPort}`, writesOn: true, doorbell: { bells, quietMs: 10, log: () => {} }, ...options })
  const base = `http://127.0.0.1:${await listen(guard)}`
  const send = async (path, method, token, value) => {
    const res = await fetch(base + path, { method, headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify(value) })
    return { status: res.status, text: await res.text() }
  }
  const tool = (name, args, token = kodaKey) => send("/mcp", "POST", token, { jsonrpc: "2.0", id: 7, method: "tools/call", params: { name, arguments: args } })
  try { await run({ tool, rung, send }) } finally { guard.close() }
}

test("every way to add a message rings once it is saved, and the answer is passed on unchanged", async () => {
  await withGuard({ doorbell: undefined }, async ({ tool }) => {
    vaultSays = asStream(saved)
    assert.match((await tool("vault_write_note", { path: FROM_KODA, body: FOR_CLAUDE })).text, /Wrote it/)
  })
  for (const [name, args] of [
    ["vault_write_note", { body: FOR_CLAUDE }], ["vault_patch_note", { operation: "append", content: FOR_CLAUDE }],
    ["vault_replace_in_note", { old_text: "x", new_text: FOR_CLAUDE }], ["vault_replace_span", { start_anchor: "x", content: FOR_CLAUDE }],
    ["vault_insert_at_anchor", { anchor: "x", position: "after", content: FOR_CLAUDE }],
  ]) {
    for (const answer of [asStream(saved), asLateStream(saved), asJson(saved)]) {
      vaultSays = answer
      await withGuard({}, async ({ tool, rung }) => {
        assert.match((await tool(name, { path: FROM_KODA, ...args })).text, /Wrote it/)
        await pause(60)
        assert.deepEqual(rung, [FROM_KODA], name)
      })
    }
  }
})
test("a write that wasn't saved doesn't ring", async () => {
  const bad = [
    asStream({ ...saved, isError: true }), (res) => res.writeHead(500).end("{}"), (res) => res.writeHead(401).end("{}"),
    (res) => res.writeHead(200, { "content-type": "application/json" }).end("not JSON"), (res) => res.writeHead(202).end(),
    (res) => asJson(saved)(res, "another call"), asJson({ content: "x".repeat(70_000) }), (res) => res.destroy(),
  ]
  for (const answer of bad) {
    vaultSays = answer
    await withGuard({}, async ({ tool, rung }) => {
      await tool("vault_write_note", { path: FROM_KODA, body: FOR_CLAUDE })
      await pause(40)
      assert.deepEqual(rung, [])
    })
  }
  vaultSays = asJson(saved)
  await withGuard({}, async ({ tool, rung }) => {
    // Refused by the guard itself: not Koda's folder.
    await tool("vault_write_note", { path: FROM_CLAUDE, body: FOR_CLAUDE })
    await pause(40)
    assert.deepEqual(rung, [])
  })
})
test("a paused agent isn't woken", async () => {
  vaultSays = asJson(saved)
  for (const change of [{ paused: true }, { writes: false }]) {
    await withGuard({}, async ({ tool, rung, send }) => {
      assert.equal((await send("/control", "PUT", siteKey, { agent: "Claude", ...change })).status, 200)
      await tool("vault_write_note", { path: FROM_KODA, body: FOR_CLAUDE })
      await pause(40)
      assert.deepEqual(rung, [])
    })
  }
})
test("a bell that hangs or fails holds up no note", async () => {
  vaultSays = asJson(saved)
  for (const bell of [() => new Promise(() => {}), async () => { throw new Error("no") }]) {
    await withGuard({ doorbell: { bells: { Claude: bell }, quietMs: 0, log: () => {} } }, async ({ tool }) => {
      for (let i = 0; i < 3; i++) {
        const started = Date.now()
        assert.equal((await tool("vault_write_note", { path: FROM_KODA, body: FOR_CLAUDE })).status, 200)
        assert.ok(Date.now() - started < 1_000)
        await pause(10)
      }
    })
  }
})
test("only with the doorbell on is a compressed answer not asked for", async () => {
  const asked = []
  vaultSays = (res, id, req) => { asked.push(req.headers["accept-encoding"]); asJson(saved)(res, id) }
  for (const options of [{}, { doorbell: undefined }]) {
    await withGuard(options, async ({ tool }) => { await tool("vault_write_note", { path: FROM_KODA, body: "x" }) })
  }
  assert.equal(asked[0], undefined)
  assert.match(asked[1], /gzip/)
})
test("/mail answers its own key only, and that key opens nothing else", async () => {
  let passedOn = 0
  vaultSays = (res, id) => { passedOn++; asJson(saved)(res, id) }
  const doorbell = { mailboxes: { Koda: openMailbox("Koda") }, mailKey, quietMs: 10, log: () => {} }
  await withGuard({ doorbell }, async ({ tool, send }) => {
    for (const token of [kodaKey, ownerToken, siteKey, "wrong"]) assert.equal((await send("/mail", "GET", token)).status, 401)
    for (const method of ["POST", "PUT", "DELETE"]) assert.equal((await send("/mail", method, mailKey)).status, 405)
    for (const path of ["/mail/", "/mail?x=1"]) assert.equal((await send(path, "GET", mailKey)).status, 404)
    assert.equal((await send("/control", "GET", mailKey)).status, 401)
    assert.equal((await tool("vault_read_note", { path: "Rules.md" }, mailKey)).status, 401)
    assert.equal((await send("/mcp", "GET", mailKey)).status, 401)
    assert.equal(passedOn, 0)

    assert.deepEqual(JSON.parse((await send("/mail", "GET", mailKey)).text), { mail: "no", ring: 0 })
    await tool("vault_write_note", { path: FROM_CLAUDE, body: FOR_KODA }, "claudes-sign-in")
    await pause(60)
    const { status, text } = await send("/mail", "GET", mailKey)
    assert.equal(status, 200)
    assert.match(text, /^\{"mail":"yes","ring":\d{13}\}$/)
    await tool("vault_read_note", { path: FROM_CLAUDE })
    await pause(20)
    assert.equal(JSON.parse((await send("/mail", "GET", mailKey)).text).mail, "no")
  })
})
test("without the key of Koda's bell there is no /mail, and it can't be one of the other keys", async () => {
  await withGuard({}, async ({ send }) => { assert.equal((await send("/mail", "GET", mailKey)).status, 404) })
  await withGuard({ doorbell: undefined }, async ({ send }) => { assert.equal((await send("/mail", "GET", mailKey)).status, 404) })
  const shared = { mailboxes: { Koda: openMailbox("Koda") }, mailKey: kodaKey }
  await assert.rejects(withGuard({ doorbell: shared }, async () => {}), /every key must be different/)
})
