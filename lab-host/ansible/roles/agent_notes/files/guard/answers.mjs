// How the guard answers a caller itself, and how it reads what one sends.
import { createHash, timingSafeEqual } from "node:crypto"

const MAX_BODY = 1024 * 1024
const sha = (s) => createHash("sha256").update(s).digest()
/** Compares two keys without giving away, by how long it takes, how much of one was right. */
export const same = (a, b) => timingSafeEqual(sha(a), sha(b))

/** Thrown to answer the caller here and now, instead of passing the request on. */
export class Answer extends Error {
  constructor(status, body, headers = {}) {
    super(`answered ${status}`)
    Object.assign(this, { status, body, headers })
  }
}
export const send = (res, { status, body, headers }) => {
  if (res.headersSent) return res.destroy()
  res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store", ...headers })
  res.end(JSON.stringify(body))
}

export const readJson = async (req) => {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > MAX_BODY) throw new Answer(413, { error: "request is too large" })
    chunks.push(chunk)
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"))
  } catch {
    throw new Answer(400, { error: "body is not JSON" })
  }
}
