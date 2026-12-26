/**
 * The AI button beside Title and Subtitle: asks the server for three lines
 * made from the text on screen (POST cms/drafts/suggest), saved or not.
 * Nothing is saved, and nothing in the box changes until the owner picks one.
 *
 * The lines are shown only while the box holds the owner's own line or one of
 * them. Typing something else puts them away.
 */
import { useEffect, useRef, useState } from 'react';
import { postJSON } from '@/lib/api';

export const SUGGEST_ROUTE = 'cms/drafts/suggest';
const NOT_READY =
  'AI suggestions arrive with the next server deploy. Type the line by hand for now.';
const TOO_SLOW = 'The suggestion took too long. Try again.';
const FAILED = 'No suggestion came back. Try again.';

/** One plain sentence for a request that brought no lines. */
export function suggestFailure(error) {
  // A server without the route answers 404 or 405 with no code of its own.
  if ((error?.status === 404 || error?.status === 405) && !error?.code) return NOT_READY;
  if (!error?.status && /timed out/i.test(error?.message ?? '')) return TOO_SLOW;
  // With a code, the sentence is the route's own; anything else is not for the page.
  return (error?.code && error.message) || FAILED;
}

const linesIn = (answer) =>
  (Array.isArray(answer?.options) ? answer.options : []).filter(
    (line) => typeof line === 'string' && line
  );

/**
 * The page draws the editor anew for each draft it opens, so nothing here can
 * reach another draft: an answer that comes after that is dropped.
 *
 * @param {{ field: 'title'|'subtitle', form: object }} args
 */
export function useLineSuggestions({ field, form }) {
  const [busy, setBusy] = useState(false);
  // `{ mine, options, shown }`: the owner's own line, the lines on offer, all shown so far.
  const [offer, setOffer] = useState(null);
  const [problem, setProblem] = useState(null);
  const value = form[field];
  // What the box holds when the answer arrives, which can be half a minute later.
  const latest = useRef(value);
  useEffect(() => {
    latest.current = value;
  }, [value]);
  // Counts requests; Done and leaving the draft move it on, so a late answer is dropped.
  const turn = useRef(0);
  useEffect(
    () => () => {
      turn.current += 1;
    },
    []
  );

  const current = offer && [offer.mine, ...offer.options].includes(value) ? offer : null;

  const ask = async () => {
    if (busy) return;
    turn.current += 1;
    const asked = turn.current;
    const isWanted = () => asked === turn.current;
    setBusy(true);
    setProblem(null);
    const shown = current?.shown ?? [];
    const { title, subtitle, body } = form;
    // After a pick the box holds a suggestion, so the owner's own line is named too.
    const avoid = [...shown, current?.mine].filter(Boolean);
    try {
      const options = linesIn(
        await postJSON(SUGGEST_ROUTE, { field, title, subtitle, body, avoid })
      );
      if (!options.length) throw new Error('no lines');
      if (!isWanted()) return;
      const held = latest.current;
      // "Try again" after a pick: the owner's own line is still the first one.
      const mine = current?.options.includes(held) ? current.mine : held;
      // A line picked from the last list stays in the new one.
      const lines = held === mine ? options : [...new Set([held, ...options])];
      setOffer({ mine, options: lines, shown: [...shown, ...options] });
    } catch (error) {
      if (isWanted()) setProblem(suggestFailure(error));
    } finally {
      if (isWanted()) setBusy(false);
    }
  };

  const close = () => {
    turn.current += 1;
    setBusy(false);
    setOffer(null);
    setProblem(null);
  };

  return { busy, ask, offer: current, problem, close };
}
