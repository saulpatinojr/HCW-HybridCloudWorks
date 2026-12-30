/**
 * The Bee card's Test (ADR 0058): the `bee` connection probe, which asks Bee
 * whether it accepts the stored token. The answer is the owner's own profile,
 * so nothing of it is passed on. No note is read.
 */
import { postJSON } from '@/lib/api';
import { unwrapProxy } from '@/lib/proxyEnvelope';

/** What a server from before this probe answers: the website goes live first. */
const UNKNOWN_PROBE = /probe must be one of/i;

export async function testBee() {
  try {
    unwrapProxy(await postJSON('connectionProbe', { probe: 'bee' }), 'Bee');
    return 'Connected to Bee.';
  } catch (error) {
    if (UNKNOWN_PROBE.test(error?.message ?? '')) {
      throw new Error('Not ready yet: this check works after the next server deploy.', {
        cause: error,
      });
    }
    throw error;
  }
}
