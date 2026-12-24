/**
 * The scans of one form: when a vault document is added to it, the document
 * is read and what the reading found is handed to the form, one document at
 * a time. Each document has its own line, keyed by its reference (`refKey`):
 *
 *   reading   the answer is awaited
 *   done      it answered; `words` says what was filled
 *   failed    it could not be read; `words` says why
 *   later     the live server has no scan route yet
 *
 * `finished` turns true once any document has been read to an answer or
 * refused as unreadable. From then on the form marks the fields that are
 * still empty, so the owner sees what the documents did not give.
 *
 * A form that shows one record after another without being drawn afresh (the
 * application window) names the record as `scope`. When the scope changes the
 * lines and `finished` start again, and an answer that comes back for an
 * earlier scope is dropped: a reading for one application never fills
 * another.
 *
 * Nothing here saves anything, and nothing is handed over after the form has
 * gone.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { scanFailure, scanVaultDocument } from './documentScan';
import { refKey } from './vaultFiles';

/**
 * Read one document: what to show on its row, the answer when there is one,
 * and whether the form's empty boxes are now to be marked (`leavesBoxes`: it
 * answered, or it cannot be read and so leaves everything to type).
 */
async function readEntry(entry, { target, asked }) {
  try {
    const answer = await scanVaultDocument(entry.vault, { target, questions: asked });
    return { status: 'done', answer, leavesBoxes: true };
  } catch (error) {
    return { ...scanFailure(error), leavesBoxes: error?.code === 'UNREADABLE' };
  }
}

/**
 * @param {object} options
 * @param {'evidence'|'application'} options.target
 * @param {object[]} [options.questions] for an application: what to ask (`scanQuestions`)
 * @param {(answer: object, entry: object, asked: object[]|undefined) => string} options.onAnswer
 *   put the answer in the form; returns the sentence that says what it did. `asked` is the
 *   questions that were sent with this reading, which may no longer be the form's
 * @param {string} [options.scope] the record the form shows now
 * @param {boolean} [options.enabled] false reads nothing (a form that may not be changed)
 */
export default function useDocumentScan({
  target,
  questions,
  onAnswer,
  enabled = true,
  scope = '',
}) {
  const [states, setStates] = useState({});
  const [finished, setFinished] = useState(false);
  // Another record on screen: its lines start empty (adjusted during render, React's rule for prop-driven state).
  const [shownScope, setShownScope] = useState(scope);
  if (shownScope !== scope) {
    setShownScope(scope);
    setStates({});
    setFinished(false);
  }
  // One at a time, in the order asked: each waits for the one before it.
  const line = useRef(Promise.resolve());
  const alive = useRef(true);
  // The newest of each, so a reading that ends later fills the form as it stands then.
  const latest = useRef({ questions, onAnswer, scope });
  useEffect(() => {
    latest.current = { questions, onAnswer, scope };
  });
  // The documents being read now, so one is never read twice at once.
  const inFlight = useRef(new Set());
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const set = (key, state) => setStates((before) => ({ ...before, [key]: state }));

  const readOne = useCallback(
    async (entry, forScope) => {
      const key = refKey(entry.vault);
      // Still the record this reading was asked for, and the form is still there?
      const current = () => alive.current && latest.current.scope === forScope;
      const asked = latest.current.questions;
      const outcome = current() ? await readEntry(entry, { target, asked }) : null;
      inFlight.current.delete(`${forScope}\n${key}`);
      // An answer for a record that is no longer shown is dropped.
      if (!outcome || !current()) return;
      const words = outcome.answer
        ? latest.current.onAnswer(outcome.answer, entry, asked)
        : outcome.words;
      set(key, { status: outcome.status, words });
      if (outcome.leavesBoxes) setFinished(true);
    },
    [target]
  );

  /** Read these entries; one that is not a vault document, or is being read, is passed over. */
  const run = useCallback(
    (entries) => {
      if (!enabled) return;
      if (target === 'application' && !latest.current.questions?.length) return;
      const forScope = latest.current.scope;
      for (const entry of (entries ?? []).filter((item) => item?.vault)) {
        const mark = `${forScope}\n${refKey(entry.vault)}`;
        if (inFlight.current.has(mark)) continue;
        inFlight.current.add(mark);
        set(refKey(entry.vault), { status: 'reading', words: '' });
        line.current = line.current.then(() => readOne(entry, forScope));
      }
    },
    [enabled, readOne, target]
  );

  const reading = Object.values(states).some((state) => state.status === 'reading');
  const available = enabled && (target !== 'application' || Boolean(questions?.length));
  return { states, run, finished, reading, available };
}
