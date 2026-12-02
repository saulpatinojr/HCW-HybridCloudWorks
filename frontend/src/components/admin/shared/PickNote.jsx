/**
 * PickNote: the line under a field that says what the last pick did (#1984).
 *
 *   Link
 *   [ https://example.com/a-piece        ] [ Pick ]
 *   Filled from a live piece: link, title. Left as typed: summary.
 *
 * A form that fills several boxes from one pick (a newsletter block, the
 * study guide form, the interview form) says what the pick filled and what
 * it left as the owner typed it. This is that line, in the secondary grey.
 * The interview form also uses it to say that the picked recording is being
 * read, and why a read failed.
 *
 * HOW A SCREEN READER GETS TO HEAR IT. Two ways, because the first alone is
 * not enough:
 *
 *   - The line is a status region (`role="status"`), and it is ALWAYS on the
 *     page, empty until there is something to say. A region that appears
 *     together with its words is often not read out.
 *   - The words change while the picker's dialog is closing, when the page
 *     behind it is still hidden from a screen reader, so the change itself
 *     can be missed. The form therefore also gives this line's `id` to its
 *     Pick button (`describedBy`), and the line is read as the button's
 *     description when focus goes back to it.
 *
 * While the line is empty it should take no room. It has no height then, and
 * it has no gap under it at any time (`mb-0`): the site puts a gap under
 * every paragraph, which under an empty line would be a gap for nothing, so
 * the line takes it back and every form that uses it is spaced the same way.
 * The gap a form puts above the line is the form's own, so the form passes
 * the class that takes that one back while the line is empty (`empty:…`) in
 * `className`.
 *
 * @param {object} props
 * @param {string} props.id the line's id, which the form also gives to its Pick button as `describedBy`
 * @param {string} [props.className] the form's own spacing for the line
 * @param {React.ReactNode} [props.children] the words, or nothing
 */
import React from 'react';
import { cn } from '@/lib/utils';

export default function PickNote({ id, className, children }) {
  return (
    <p
      id={id}
      role="status"
      className={cn('mb-0 text-xs font-normal text-muted-foreground', className)}
    >
      {children}
    </p>
  );
}
