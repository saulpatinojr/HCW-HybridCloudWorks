// What the doorbell hears: the vault server's answers as they pass through the
// guard. It only listens. The caller gets the same answer at the same time.
import { READ_TOOLS } from "./rules.mjs"

const LONGEST = 64 * 1024 // the answer to a write is one short line

const eventsIn = (text) => text.split(/\r?\n\r?\n/)
  .map((event) => event.split(/\r?\n/).filter((line) => line.startsWith("data:")).map((line) => line.slice(5)).join("\n"))
  .filter((data) => data.trim())

/** Whether the vault server says that this one call was done. Anything unclear is a no. */
const wasDone = async (answer, id) => {
  if (answer.statusCode !== 200) return false
  const chunks = []
  let size = 0
  await new Promise((resolve) => {
    answer.on("data", (chunk) => {
      size += chunk.length
      if (size <= LONGEST) chunks.push(chunk)
    })
    answer.on("end", resolve)
    answer.on("close", resolve)
  })
  if (size > LONGEST) return false
  const text = Buffer.concat(chunks).toString("utf8")
  const isStream = String(answer.headers["content-type"]).startsWith("text/event-stream")
  try {
    const reply = (isStream ? eventsIn(text) : [text]).map((part) => JSON.parse(part)).find((part) => part.id === id)
    return Boolean(reply?.result) && !reply.result.isError
  } catch {
    return false
  }
}

/** A listener for the answer to this message, or undefined when the doorbell has no use for it. */
export const listenerFor = (doorbell, agent, message) => {
  if (!doorbell || message.method !== "tools/call") return undefined
  const { name, arguments: args } = message.params
  if (name === "vault_read_note") return async (answer) => { if (answer.statusCode === 200) doorbell.read(agent, args?.path) }
  if (READ_TOOLS.has(name)) return undefined
  const added = String(args.body ?? args.content ?? args.new_text ?? "")
  return async (answer) => { if (await wasDone(answer, message.id)) doorbell.saved(agent, args.path, added) }
}
