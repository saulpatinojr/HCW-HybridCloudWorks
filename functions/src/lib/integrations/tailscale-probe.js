/**
 * integrations/tailscale-probe.js — the Tailscale card's Test (#2140): what
 * connection-probe.js needs to build its `tailscale` probe, kept apart so the
 * probe table stays a table.
 *
 * The probe trades a read-only OAuth client (scope `devices:core:read`) for a
 * one-hour token, reads the device list of the token's own tailnet, and
 * relays three things: how many devices there are, how many are connected,
 * and whether the lab host is there and connected. No device name, address,
 * id, user or tailnet name, and none of Tailscale's own error text, leaves
 * this module.
 */
import { ProbeAuthenticationError } from './probe-answer.js';

/**
 * The Tailscale probe's addresses and how it recognises the lab host.
 *
 * `tokenUrl` is Tailscale's OAuth token endpoint and `devicesUrl` the device
 * list of the tailnet the token belongs to (`-` stands for "the token's own
 * tailnet", so no tailnet name is stored or sent):
 * https://tailscale.com/docs/features/oauth-clients, read 2026-12-05.
 *
 * The lab host is the device carrying `labHostTag`, or, before tags are set
 * up, the device whose machine name is `labHostName`. Both are plain names
 * this estate chose, not secrets.
 */
export const TAILSCALE_PROBE = Object.freeze({
  tokenUrl: 'https://api.tailscale.com/api/v2/oauth/token',
  devicesUrl: 'https://api.tailscale.com/api/v2/tailnet/-/devices',
  labHostTag: 'tag:hcw-lab',
  labHostName: 'hcw-lab',
});

/** The settings the probe reads, in the order the card lists them. */
export const TAILSCALE_SETTINGS = Object.freeze(['TAILSCALE_CLIENT_ID', 'TAILSCALE_CLIENT_SECRET']);

/**
 * `connectedToControl` is the device list's "connected now" field: "Indicates
 * if the device recently maintained a TCP connection to the Tailscale control
 * server", and it is among the fields the list returns by default (Tailscale
 * API, Device schema and "List tailnet devices", read from
 * https://api.tailscale.com/api/v2?outputOpenapiSchema=true on 2026-12-05).
 * The schema has no other connection field.
 */
const isConnected = (device) => device?.connectedToControl === true;

const isLabHost = (device) =>
  (Array.isArray(device?.tags) && device.tags.includes(TAILSCALE_PROBE.labHostTag)) ||
  (typeof device?.hostname === 'string' && device.hostname.toLowerCase() === TAILSCALE_PROBE.labHostName);

/** `online`, `offline`, or `not-joined` when no device is the lab host. */
function labHostState(devices) {
  const lab = devices.filter(isLabHost);
  if (!lab.length) return 'not-joined';
  return lab.some(isConnected) ? 'online' : 'offline';
}

/**
 * What the probe relays from the device list: the device count, how many are
 * connected now, and the lab host's state. All three are null when the answer
 * is not a device list.
 */
export function summarizeTailscaleDevices(data) {
  const devices = Array.isArray(data?.devices) ? data.devices : null;
  if (!devices) return { devices: null, online: null, labHost: null };
  return {
    devices: devices.length,
    online: devices.filter(isConnected).length,
    labHost: labHostState(devices),
  };
}

/**
 * The token request's form body. Tailscale's endpoint "accepts requests that
 * conform to the OAuth 2.0 client credentials grant request format" (RFC 6749
 * §4.4.2, where `grant_type=client_credentials` is required), and its own
 * example sends `client_id` and `client_secret` as form fields
 * (https://tailscale.com/docs/features/oauth-clients, read 2026-12-05).
 */
export function tailscaleTokenRequestBody(values) {
  return new URLSearchParams({
    grant_type: 'client_credentials',
    client_id: values.TAILSCALE_CLIENT_ID,
    client_secret: values.TAILSCALE_CLIENT_SECRET,
  }).toString();
}

/** The token endpoint's own words, kept for the log's detail, never the answer. */
function tokenErrorDetail(data) {
  return [data?.error, data?.error_description]
    .filter((part) => typeof part === 'string' && part.trim())
    .join(': ');
}

/**
 * The probe's `authenticate` step: one token exchange, then the Bearer
 * header for the device list. The form body and the secret as it is encoded
 * in it are the secret in other spellings, so both are redacted too.
 */
export async function authenticateTailscale({ values, exchange }) {
  const body = tailscaleTokenRequestBody(values);
  const { ok, status, data } = await exchange(TAILSCALE_PROBE.tokenUrl, {
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
    },
    body,
    secrets: [body, encodeURIComponent(values.TAILSCALE_CLIENT_SECRET)],
  });
  const token = typeof data?.access_token === 'string' ? data.access_token.trim() : '';
  if (ok && token) return { headers: { Authorization: `Bearer ${token}` } };
  throw new ProbeAuthenticationError(
    ok
      ? 'Tailscale answered the token request without an access token'
      : 'Tailscale refused the OAuth client ID and secret',
    { status, detail: tokenErrorDetail(data) }
  );
}

/** The GET the probe makes once it holds a token. */
export function tailscaleDevicesRequest() {
  return { url: TAILSCALE_PROBE.devicesUrl, headers: { Accept: 'application/json' } };
}

/** This module's sentence for a refused device list, or null for the default. */
export function tailscaleFailureSentence(status) {
  return status === 403
    ? 'Tailscale refused the device list: the OAuth client needs the Devices Core read scope (devices:core:read)'
    : null;
}
