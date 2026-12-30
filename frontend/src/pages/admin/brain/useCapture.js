/**
 * A note started from another admin Page (`?capture=new`, lib/brainCapture.js):
 * it opens filled and unsaved, and once the owner has saved it, its id goes
 * back to the record it was started from. `notice` is what to say about that.
 */
import { useCallback, useRef, useState } from 'react';
import { handBack, readCapture } from '@/lib/brainCapture';

export function useCapture(openFilled) {
  const [notice, setNotice] = useState(null); // { recordId, problem }
  // The note still to be saved or handed back: { noteId, returnTo }; no returnTo for an empty one.
  const waiting = useRef(null);

  const openNew = useCallback(
    (state) => {
      const { fields, returnTo } = readCapture(state);
      const noteId = crypto.randomUUID();
      waiting.current = { noteId, returnTo };
      setNotice(null);
      openFilled({ ...fields, id: noteId });
    },
    [openFilled]
  );

  /** `settle` gives the page the saved note's own address, in place of `?capture=new`. */
  const saved = async (item, settle) => {
    const due = waiting.current;
    if (due?.noteId !== item.id) return;
    waiting.current = null;
    settle(item.id);
    if (!due.returnTo) return;
    const problem = await handBack(due.returnTo, item.id);
    // Not kept: the next save of this note tries again.
    if (problem) waiting.current = due;
    setNotice({ recordId: due.returnTo.recordId, problem });
  };

  return { openNew, saved, notice };
}
