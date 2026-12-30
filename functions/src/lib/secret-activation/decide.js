/**
 * decide.js — read a saved key and ask its service about it (ADR 0059).
 * Changes nothing: settle.js writes down what comes of it.
 */
import { isCurrentActivation } from '../secret-state.js';
import { rejectSecretValue } from '../secret-value-rules.js';
import { checkFor, checkedWith } from './checks.js';
import { olderToHold, withValues } from './fallback.js';

/** The newest saved value of a key, and of every key it is checked together with. */
async function readSaved(reader, name) {
  const saved = { [name]: await reader.read(name) };
  for (const partner of checkedWith(name)) {
    try {
      saved[partner] = await reader.read(partner);
    } catch (error) {
      // Never saved: the check itself says that it is missing.
      if (error?.status !== 404) throw error;
    }
  }
  return saved;
}

/** The accepted decision that already covers exactly these values, or null. */
function alreadyAccepted(record, saved) {
  const current = isCurrentActivation(record) ? record.activation : null;
  if (current?.result !== 'active') return null;
  // A failure seen since then is a reason to ask again, not to repeat "accepted".
  if (Date.parse(record.lastFailAt ?? '') > Date.parse(current.decidedAt ?? '')) return null;
  const same = Object.entries(saved).every(([secret, { version }]) => current.together?.[secret] === version);
  return same ? current : null;
}

/** The answer for a key no service can confirm: only its shape says anything. */
const unchecked = (saved, refusal) =>
  refusal
    ? { result: 'rejected', sentence: refusal, status: null }
    : {
        result: 'active',
        checked: false,
        values: saved,
        sentence: 'In use now. No service can confirm this one, so only its shape was checked.',
        status: null,
      };

function heldSentence(held) {
  if (!held) return 'A server that is running keeps the key it has.';
  return held.works
    ? 'The site goes on using an earlier key, which still works.'
    : 'A server that is running keeps the key it has. One that starts later uses an earlier key, which could not be checked just now.';
}

function whatToDo(name) {
  const partners = checkedWith(name);
  return partners.length
    ? `It is checked together with ${partners.join(' and ')}: if you are replacing both, save both, then activate.`
    : 'Paste a correct key and save it.';
}

const noAnswer = ({ outcome, sentence, status }) => {
  const next = outcome === 'incomplete' ? 'Save what is missing, then try again.' : 'Try again in a few minutes.';
  return { result: 'unreachable', status, sentence: `${sentence} Nothing was changed. ${next}` };
};

/**
 * Read the saved value, and that of any key it is checked together with, and
 * ask the service about them as one. `values` maps each secret to the
 * `{ value, version }` workers should run: the saved ones when accepted,
 * older ones when refused and there are some to fall back on.
 */
export async function decide(deps, name, records) {
  const started = Date.now();
  const saved = await readSaved(deps.reader, name);

  // Pressed twice, or by two people: the same answer, and the service is not asked again.
  const current = alreadyAccepted(records[name] ?? {}, saved);
  if (current) return { ...current, status: null, repeated: true, values: saved };

  const check = checkFor(name);
  const shape = rejectSecretValue(saved[name].value);
  const refusal = shape ? `The saved key cannot be right: ${shape}.` : null;
  if (!check) return unchecked(saved, refusal);

  const verdict = refusal
    ? { outcome: 'rejected', sentence: refusal, status: null }
    : await deps.runCheck(check, withValues(deps.env, saved));
  if (verdict.outcome === 'valid') {
    return { result: 'active', checked: true, values: saved, sentence: `${verdict.sentence} In use now.`, status: null };
  }
  if (verdict.outcome !== 'rejected') return noAnswer(verdict);

  const held = await olderToHold(deps, check, saved, started);
  return {
    result: 'rejected',
    status: verdict.status,
    values: held?.values ?? {},
    refused: saved,
    held: Boolean(held),
    sentence: `${verdict.sentence} ${heldSentence(held)} ${whatToDo(name)}`,
  };
}
