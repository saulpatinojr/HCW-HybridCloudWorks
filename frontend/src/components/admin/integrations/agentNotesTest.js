/**
 * The Agent Vault card's Test (ADR 0057): the `agentNotes` connection probe,
 * which asks the lab host's notes guard for the two agents' switches with the
 * stored key. Nothing changes, and no note is read.
 */
import { postJSON } from '@/lib/api';
import { unwrapProxy } from '@/lib/proxyEnvelope';

/** What a server from before this probe answers: the website goes live first. */
const UNKNOWN_PROBE = /probe must be one of/i;

/** The sentence for a probe answer. */
function describeAgentNotes({ writesOn, paused } = {}) {
  const writing = writesOn ? 'writing is on' : 'writing is off for the whole vault';
  const stopped = paused > 0 ? `${paused} of 2 agents paused` : 'no agent is paused';
  return `Connected:  ${writing}; ${stopped}.`;
}

export async function testAgentNotes() {
  try {
    const answer = await postJSON('connectionProbe', { probe: 'agentNotes' });
    return describeAgentNotes(unwrapProxy(answer, 'Agent Vault'));
  } catch (error) {
    if (UNKNOWN_PROBE.test(error?.message ?? '')) {
      throw new Error('Not ready yet: this check works after the next server deploy.', {
        cause: error,
      });
    }
    throw error;
  }
}
