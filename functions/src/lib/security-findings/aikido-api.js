/**
 * Where Aikido lives and how the server signs in to it.
 *
 * Aikido's public API takes an access token minted by OAuth 2's client
 * credentials grant: `POST /api/oauth/token` with the client id and secret as
 * HTTP Basic auth and `{"grant_type":"client_credentials"}`, answering
 * `{ access_token, expires_in, token_type }`
 * (https://apidocs.aikido.dev/reference/authorization, retrieved 2026-12-05).
 * The client is created by the owner as a "Private" app in Aikido's settings
 * (https://app.aikido.dev/settings/integrations/api/aikido/rest).
 *
 * REGIONS. Aikido runs one API server per region and a workspace lives in one
 * of them (https://apidocs.aikido.dev/reference/getworkspaceinfo-1 lists eu,
 * us, au and me). AIKIDO_REGION picks the server for `/api/public/v1`; unset
 * means eu, the address Aikido's own examples use. A value outside the list is
 * treated as unset, never put into a URL. Signing in is not regional: the
 * Authorization page names one token address for every workspace,
 * AIKIDO_TOKEN_URL.
 *
 * The secret is only ever in an Authorization header and is never logged or
 * returned; the access token likewise.
 */

import { createHash } from "node:crypto";

export const AIKIDO_REGIONS = Object.freeze({
  eu: "https://app.aikido.dev",
  us: "https://app.us.aikido.dev",
  au: "https://app.au.aikido.dev",
  me: "https://app.me.aikido.dev",
});

export const DEFAULT_REGION = "eu";

/** The region's app origin (`https://app.aikido.dev`), from AIKIDO_REGION. */
export function aikidoOrigin(env = process.env) {
  const asked = String(env?.AIKIDO_REGION ?? "")
    .trim()
    .toLowerCase();
  return AIKIDO_REGIONS[asked] ?? AIKIDO_REGIONS[DEFAULT_REGION];
}

/** Aikido's one sign-in address, the same for every region (see REGIONS above). */
export const AIKIDO_TOKEN_URL = "https://app.aikido.dev/api/oauth/token";
export const apiBase = (origin) => `${origin}/api/public/v1`;

/** `Basic base64(id:secret)`, the header Aikido's token endpoint reads. */
export function basicAuth(clientId, clientSecret) {
  return Buffer.from(`${clientId}:${clientSecret}`, "utf8").toString("base64");
}

/** The JSON body of the token request. */
export const TOKEN_REQUEST_BODY = JSON.stringify({
  grant_type: "client_credentials",
});

/** Refresh a minute before Aikido says the token runs out. */
const EXPIRY_MARGIN_MS = 60_000;
const DEFAULT_LIFETIME_S = 3600;
const REQUEST_TIMEOUT_MS = 15_000;

/**
 * A token source that asks Aikido once and reuses the token until shortly
 * before it expires, or until `invalidate()` is called. Resolves `{ ok: true, token }` or `{ ok: false, status }`;
 * never throws for an HTTP status, and never caches a refusal.
 *
 * @param {object} deps
 * @param {typeof fetch} deps.fetch
 * @param {() => number} deps.nowMs
 */
export function createAikidoTokenSource({ fetch: fetchImpl, nowMs }) {
  let held = null;
  async function token({ origin, clientId, clientSecret }) {
    // A changed secret (a rotation) must sign in again, so it is part of the
    // key, as a one-way hash that is held in memory only and never logged.
    const key = `${origin}|${clientId}|${createHash("sha256").update(clientSecret).digest("hex")}`;
    if (held && held.key === key && nowMs() < held.until)
      return { ok: true, token: held.token };
    held = null;
    const response = await fetchImpl(AIKIDO_TOKEN_URL, {
      method: "POST",
      headers: {
        Authorization: `Basic ${basicAuth(clientId, clientSecret)}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: TOKEN_REQUEST_BODY,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    let data = null;
    try {
      data = JSON.parse(await response.text());
    } catch {
      data = null;
    }
    const value =
      typeof data?.access_token === "string" ? data.access_token.trim() : "";
    if (!response.ok || !value)
      return {
        ok: false,
        status: response.status,
        unreadable: response.ok,
        // A 429 at sign-in passes Aikido's own wait on to the page.
        retryAfter: response.headers?.get?.("retry-after") ?? null,
      };
    const lifetime =
      Number.isFinite(data?.expires_in) && data.expires_in > 0
        ? data.expires_in
        : DEFAULT_LIFETIME_S;
    held = {
      key,
      token: value,
      until: nowMs() + lifetime * 1000 - EXPIRY_MARGIN_MS,
    };
    return { ok: true, token: value };
  }
  /** Forget the held token, so the next call signs in again (after Aikido refused it). */
  token.invalidate = () => {
    held = null;
  };
  return token;
}
