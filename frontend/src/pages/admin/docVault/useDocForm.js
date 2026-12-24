/**
 * The paste / edit form's state: which form is open (none, a new document or
 * an edit of the open one), what is typed, and whether that differs from where
 * it started. The text lives only here until it is saved; nothing is kept in
 * the browser's storage, so a private letter is never left behind on the
 * machine by a form that was closed.
 */
import { useCallback, useState } from 'react';
import { CATEGORIES, emptyForm, formFromDocument, formProblem, isDirty } from './docVaultModel';
import { categoryOptions } from './foldersModel';

/**
 * @param {readonly string[]} [categories] The folders a document may be filed
 *   in: the server's list when it sent one. Left out, the built-in ones.
 */
export function useDocForm(categories = CATEGORIES) {
  const [mode, setMode] = useState(null);
  const [form, setForm] = useState(emptyForm());
  const [original, setOriginal] = useState(emptyForm());

  const begin = useCallback((nextMode, start) => {
    setForm(start);
    setOriginal(start);
    setMode(nextMode);
  }, []);

  /** A blank form for a document to paste; `category` is the filter in force, if any. */
  const startNew = useCallback(
    (category) => begin('paste', emptyForm(category || undefined)),
    [begin]
  );

  /** The open document's own fields, to edit. */
  const startEdit = useCallback((doc) => begin('edit', formFromDocument(doc)), [begin]);

  const change = useCallback(
    (field, value) => setForm((previous) => ({ ...previous, [field]: value })),
    []
  );

  const cancel = useCallback(() => setMode(null), []);

  /**
   * A folder was renamed while the form is open: a form that was on the old
   * name is on the new one, and where it started moves with it, so the form
   * is no more "changed" than it was.
   */
  const recategorize = useCallback((from, to) => {
    const names = [].concat(from);
    const moved = (fields) =>
      names.includes(fields.category) ? { ...fields, category: to } : fields;
    setForm(moved);
    setOriginal(moved);
  }, []);

  // While editing, the document's own category is always on offer, even when
  // its folder has been removed since: it can then still be saved and moved.
  const offered = categoryOptions(categories, mode === 'edit' ? original.category : undefined);

  return {
    mode,
    form,
    /** What the form's Category pull-down offers. */
    categories: offered,
    dirty: mode !== null && isDirty(form, original),
    problem: mode === null ? null : formProblem(form, offered),
    startNew,
    startEdit,
    change,
    cancel,
    recategorize,
  };
}
