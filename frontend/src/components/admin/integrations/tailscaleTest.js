/**
 * The Tailscale card's Test (#2140), kept out of serviceRegistry.jsx so the
 * registry stays a table of cards.
 *
 * It runs the `tailscale` connection probe, which exchanges the stored OAuth
 * client ID and secret for a one-hour token on the server and reads the
 * device list. Only three facts come back: how many devices, how many are
 * connected, and the lab host's state. Never a device's name.
 */
import { postJSON } from '@/lib/api';
import { unwrapProxy } from '@/lib/proxyEnvelope';

/** What the probe says about the lab host (`online`, `offline`, `not-joined`), in words. */
const LAB_HOST_WORDS = Object.freeze({
  online: 'the lab host is connected',
  offline: 'the lab host is on the network but not connected right now',
  'not-joined': 'the lab host has not joined yet',
});

/** The sentence for a probe answer; exported for its test. */
export function describeTailscale(body) {
  const devices = body?.devices;
  if (!Number.isInteger(devices)) return 'Connected to Tailscale.';
  const online = Number.isInteger(body?.online) ? `, ${body.online} connected` : '';
  const lab = LAB_HOST_WORDS[body?.labHost];
  const count = `${devices} device(s)${online}`;
  return lab ? `Connected — ${count}; ${lab}.` : `Connected — ${count}.`;
}

export async function testTailscale() {
  return describeTailscale(
    unwrapProxy(await postJSON('connectionProbe', { probe: 'tailscale' }), 'Tailscale')
  );
}
