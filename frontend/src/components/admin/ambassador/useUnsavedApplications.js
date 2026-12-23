/**
 * What the owner has typed in application windows and not saved, kept by the
 * Ambassador page for as long as it is open. Going to the Evidence tab to add
 * something, or back to the list, then loses nothing: the window opens again
 * with the text still in it. It is kept in this tab's memory only, never in
 * the browser's storage.
 */
import { useCallback, useMemo, useState } from 'react';

export default function useUnsavedApplications() {
  const [forms] = useState(() => new Map());
  const [unsaved, setUnsaved] = useState(false);

  /** The unsaved form of an application, or undefined. */
  const read = useCallback((id) => forms.get(id), [forms]);

  /** Keep an application's form, or drop it with null once it is saved. */
  const keep = useCallback(
    (id, form) => {
      if (form) forms.set(id, form);
      else forms.delete(id);
      setUnsaved(forms.size > 0);
    },
    [forms]
  );

  return useMemo(() => ({ read, keep, unsaved }), [read, keep, unsaved]);
}
