// The two ways the guard talks to the vault server behind it.
import http from "node:http"

const NOT_PASSED_ON = ["connection", "keep-alive", "transfer-encoding", "content-length", "expect", "upgrade"]
const FOR_THE_QUESTION = [
  "host", "authorization", "mcp-session-id", "mcp-protocol-version",
  "x-forwarded-for", "x-forwarded-proto", "x-forwarded-host",
]
// The answers that only a sign-in it accepted can get: a reply, or a complaint
// about the session. A limit or a fault is no yes.
const SIGNED_IN = new Set([200, 202, 400, 404])

/** A caller's headers, less the ones that belong to its own connection. */
export const passedOn = (req) => Object.fromEntries(Object.entries(req.headers).filter(([name]) => !NOT_PASSED_ON.includes(name)))

export const vaultServer = (address) => {
  const { hostname, port } = new URL(address)
  const request = (method, headers, onAnswer) => http.request({ host: hostname, port: port || 80, method, path: "/mcp", headers }, onAnswer)

  return {
    /** Passes a request on and its answer back, as it comes. listen, if given, hears the answer too. */
    forward: (req, res, headers, body, listen) => {
      const up = request(req.method, headers, (answer) => {
        res.writeHead(answer.statusCode, answer.headers)
        answer.pipe(res)
        listen?.(answer).catch((e) => console.error("doorbell error:", e.name))
        answer.on("error", () => res.destroy())
      })
      up.on("error", () => {
        if (res.headersSent) return res.destroy()
        res.writeHead(502, { "content-type": "application/json", "cache-control": "no-store" })
        res.end(JSON.stringify({ error: "vault server is not answering" }))
      })
      res.on("close", () => up.destroy())
      up.end(body)
    },

    /** Asks whether a sign-in is good: null when it is, else the server's own refusal. */
    refusedSignIn: (req) => new Promise((resolve, reject) => {
      const body = Buffer.from(JSON.stringify({ jsonrpc: "2.0", id: 0, method: "ping" }))
      const own = Object.fromEntries(FOR_THE_QUESTION.filter((name) => req.headers[name]).map((name) => [name, req.headers[name]]))
      const headers = { ...own, "content-type": "application/json", accept: "application/json, text/event-stream", "content-length": body.length }
      const up = request("POST", headers, (answer) => {
        answer.resume()
        resolve(SIGNED_IN.has(answer.statusCode) ? null : { status: answer.statusCode, signInAt: answer.headers["www-authenticate"] })
      })
      up.setTimeout(10_000, () => up.destroy(new Error("vault server did not answer")))
      up.on("error", reject)
      up.end(body)
    }),
  }
}
