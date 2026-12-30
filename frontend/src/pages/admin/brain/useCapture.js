/**
 * A note started from another admin Page (`?capture=new`, lib/brainCapture.js):
 * it opens filled and unsaved, and once the owner has saved it, its id goes
 * back to the record it was started from. `notice` is what to say about that.
 */
import { useCallback, useRef, useState } from 'react';
import { handBack, readCapture } from '@/lib/brainCapture';

export function useCapture(openFilled) {
  const [notice, setNotice] = useState(null); // { recordId, problem }
  // The note still to be handed back: { noteId, returnTo }.
  const waiting = useRef(null);

  const openNew = useCallback(
    (state) => {
      const { fields, returnTo } = readCapture(state);
      const noteId = crypto.randomUUID();
      waiting.current = returnTo && { noteId, returnTo };
      setNotice(null);
      openFilled({ ...fields, id: noteId });
    },
    [openFilled]
  );

  const saved = async (item) => {
    const due = waiting.current;
    if (!due || due.noteId !== item.id) return;
    waiting.current = null;
    const problem = await handBack(due.returnTo, item.id);
    // Not kept: the next save of this note tries again.
    if (problem) waiting.current = due;
    setNotice({ recordId: due.returnTo.recordId, problem });
  };

  return { openNew, saved, notice };
}
