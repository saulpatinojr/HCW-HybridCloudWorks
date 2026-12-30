/**
 * What the board's two row editors (parts and scores) share: replacing and
 * removing a row, and where the keyboard goes after a Remove.
 *
 * Removing a row takes away the button that was pressed, and a browser then
 * drops focus to the top of the page. So after a Remove, focus moves to the
 * first box of the row that took its place, or to the Add button when the
 * removed row was the last one.
 */
import { useEffect, useRef } from 'react';

/**
 * @param {object[]} rows - the editor's rows, each with a `rowKey`
 * @param {(rows: object[]) => void} onChange - hands the new rows to the form
 * @param {(row: object) => string} firstFieldId - the id of a row's first box
 * @returns {{ replace: Function, remove: Function, addButtonRef: object }}
 */
export function useRowEditor(rows, onChange, firstFieldId) {
  const addButtonRef = useRef(null);
  // The position a row was just removed from; null when none was.
  const removedAt = useRef(null);

  useEffect(() => {
    if (removedAt.current === null) return;
    const next = rows[removedAt.current];
    removedAt.current = null;
    const target = next ? document.getElementById(firstFieldId(next)) : addButtonRef.current;
    target?.focus();
  });

  const replace = (index, next) => onChange(rows.map((row, i) => (i === index ? next : row)));
  const remove = (index) => {
    removedAt.current = index;
    onChange(rows.filter((_, i) => i !== index));
  };
  return { replace, remove, addButtonRef };
}
