/**
 * usePickedRead: read one record after it was picked (#1984).
 *
 * The shared picker lists a few small things about each record: a title, a
 * day, a link. Some forms need more than a row may carry. The interview form
 * needs a stored recording's transcript, which is private and can be long,
 * so it is never part of a list. Such a form picks a row and then reads that
 * one record, by id, from the route of the Page that owns it. This hook is
 * that second step, written once:
 *
 *   const reading = usePickedRead({ read, onAnswer, problemWords });
 *   <PickRecordButton onPick={reading.start} busy={reading.reading} … />
 *
 * WHAT IT LOOKS AFTER.
 *
 *   - Only the latest pick counts. Each `start` is numbered, and an answer
 *     (or a failure) that is not for the newest number is dropped. So a slow
 *     answer for an earlier pick never lands after a later one, and a second
 *     press of the same row fills the form once.
 *   - Nothing is handed over after the form has left the page.
 *   - It keeps no copy of the answer. The answer goes to `onAnswer` and
 *     nowhere else: what is read may be private, and the form's own state is
 *     the one place it should be.
 *   - A failure becomes the form's own sentence (`problemWords`), never the
 *     error's text, so nothing the far end said is put on the page here.
 *   - `onAnswer` is the form's handler as of its latest draw, so it sees
 *     what the form holds when the answer arrives, not what it held when the
 *     row was pressed. A form that must not replace what the owner typed
 *     while the read was out can therefore check the box as it is now.
 *
 * @param {object} options
 * @param {(row: object) => Promise<any>} options.read reads the one record a row names
 * @param {(answer: any, row: object) => void} options.onAnswer gets the answer of the latest pick
 * @param {(error: any) => string} options.problemWords the sentence to show for a failed read
 * @returns {{ reading: boolean, problem: string, start: (row: object) => Promise<void> }}
 *   `reading` is true while the latest read is out; `problem` is the
 *   sentence for the latest read when it failed, '' otherwise (it is cleared
 *   when the next read starts); `start` begins a read for a picked row.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

const IDLE = Object.freeze({ reading: false, problem: '' });
const READING = Object.freeze({ reading: true, problem: '' });

/** One read: the answer, or the failure, never a throw. */
async function attempt(read, row) {
  try {
    return { answer: await read(row) };
  } catch (error) {
    return { failed: true, error };
  }
}

export function usePickedRead({ read, onAnswer, problemWords }) {
  const [state, setState] = useState(IDLE);
  // The number of the newest pick. Leaving the page moves it on, so an
  // answer still on its way then matches nothing.
  const newest = useRef(0);
  // The form's functions as of its latest draw.
  const form = useRef({ read, onAnswer, problemWords });
  // A layout effect, so the latest handler is in place before the browser
  // handles anything else: a late answer always sees what the owner typed.
  useLayoutEffect(() => {
    form.current = { read, onAnswer, problemWords };
  });
  useEffect(
    () => () => {
      newest.current += 1;
    },
    []
  );

  const start = useCallback(async (row) => {
    newest.current += 1;
    const mine = newest.current;
    setState(READING);
    const outcome = await attempt(form.current.read, row);
    if (mine !== newest.current) return;
    if (outcome.failed) {
      setState({ reading: false, problem: form.current.problemWords(outcome.error) });
      return;
    }
    setState(IDLE);
    form.current.onAnswer(outcome.answer, row);
  }, []);

  return { reading: state.reading, problem: state.problem, start };
}
