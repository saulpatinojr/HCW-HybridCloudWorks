/**
 * The visitor accounts' part of the Hybrid Lab card's Test (ADR 0065), kept out
 * of serviceRegistry.jsx so the registry stays a table of cards.
 *
 * Each of the two tokens has a probe on the server, which asks Coder whose
 * token it is. Neither exists until the owner has made it, and the card's Test
 * must not fail for that, so a token that is not set is said and is no failure.
 * One that is set and wrong is a failure.
 */
import { postJSON } from '@/lib/api';

const PLACES = Object.freeze([
  { probe: 'coderVisitorFirst', place: 'first' },
  { probe: 'coderVisitorSecond', place: 'second' },
]);

/** One place's answer: `working`, `unset`, `unknown` (a server without the check, or no answer), or a throw with the server's sentence. */
async function askPlace({ probe, place }) {
  const answer = await postJSON('connectionProbe', { probe }).catch(() => null);
  if (!answer) return 'unknown';
  if (answer.code === 'INTEGRATION_NOT_CONFIGURED') return 'unset';
  if (!answer.ok) {
    throw new Error(
      `The token of the ${place} visitor place does not work: ${answer.error || 'no reason was given'}`
    );
  }
  return 'working';
}

/** The sentence the card adds: how many of the two places can take a visitor, or nothing when neither answered. */
export async function describeVisitorPlaces() {
  const states = await Promise.all(PLACES.map(askPlace));
  if (states.every((state) => state === 'unknown')) return '';
  const working = states.filter((state) => state === 'working').length;
  return working === 0
    ? ' No visitor place has a token yet.'
    : ` ${working} of ${PLACES.length} visitor places have a working token.`;
}
