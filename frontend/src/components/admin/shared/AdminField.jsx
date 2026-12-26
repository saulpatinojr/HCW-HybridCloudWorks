/**
 * AdminField: a label, the control, and the line under it, for an admin form.
 *
 *   Title
 *   [ A made-up title                    ]
 *   A claim or a number, not a topic.
 *
 * WHY IT EXISTS. A screen reader (software that reads the page aloud) reads a
 * control together with the lines the control names as its description, in
 * `aria-describedby`. A hint that is only drawn under a box is on screen and
 * never read. Several forms each had their own small `Field` that drew the
 * hint and left it to every box to name it; this one owns the ids of the
 * lines and gives the control its description, so a form cannot draw a hint
 * and forget to tie it.
 *
 * THE LINES, AND WHAT THE CONTROL NAMES.
 *   - `hint` is text only. Its id is `<id>-hint`, and the control names it
 *     whenever it is drawn.
 *   - `error` takes the hint's place: when there is an error the hint is not
 *     drawn, and the control names the error (`<id>-error`) alone and is
 *     marked invalid.
 *   - Nothing is named when no line is drawn, so the attribute never points
 *     at a line that is not on the page.
 *
 * THE CONTROL. Give it in one of two ways:
 *   - one element that IS the control (`<Input id="x" … />`, a `<select>`).
 *     The field adds `aria-describedby` and, on an error, `aria-invalid` to
 *     it, after anything the element already names there. A component of
 *     your own given here must pass those two attributes on to its control;
 *   - a function, when the control sits inside something else (a row with a
 *     button beside the box). It is called with `{ id, describedBy, invalid }`
 *     and writes `aria-describedby={describedBy}` on the control itself.
 * Anything else (two elements, or a fragment around them) is drawn as given
 * and told nothing, so a field with a hint or an error takes one element or
 * a function.
 * The control's `id` is written on the control, the same as the field's `id`,
 * which is what the label points at. Written, not spread: the test that
 * checks every box has a spoken name reads the code
 * (`inputs-have-names.test.js`).
 *
 * THE LOOK is the form's own: each form passes its classes for the wrapper,
 * the label and the hint, so moving a form onto this field changes nothing a
 * sighted reader sees. `plainLabel` draws a bare `<label>` with only the
 * form's classes, for a form that does not use the shared `Label` look.
 * `wrap` draws the label around the control and its lines (the Events form
 * does), for controls that carry their own `aria-label`; the lines are then
 * `<span>`s, because a paragraph may not sit inside a label, and `id` may be
 * left out, since nothing points at the control.
 *
 * @param {object} props
 * @param {string} [props.id] the control's id; made up when left out
 * @param {React.ReactNode} props.label
 * @param {React.ReactNode} [props.beside] buttons on the label's line, outside the label (not with `wrap`)
 * @param {React.ReactNode} [props.hint] text only
 * @param {React.ReactNode} [props.error] takes the hint's place
 * @param {boolean} [props.wrap] the label wraps the control and its lines
 * @param {boolean} [props.plainLabel] a bare `<label>`, not the shared `Label`
 * @param {string} [props.className] the wrapper's classes
 * @param {string} [props.labelClassName]
 * @param {string} [props.hintClassName]
 * @param {string} [props.errorClassName]
 * @param {React.ReactNode | ((control: { id: string, describedBy?: string, invalid?: true }) => React.ReactNode)} props.children
 */
import React, { useId } from 'react';
import { Label } from '@/components/ui/label';
import { joinIds } from '@/lib/ariaIds';
import { cn } from '@/lib/utils';

const HINT = 'text-xs text-muted-foreground';
const ERROR = 'text-xs text-bad';

/**
 * The id of the line that describes a control, for `aria-describedby`: the
 * error when there is one, else the hint when there is one, else nothing.
 * These are the lines `AdminField` draws under the same `id`.
 */
export function fieldDescribedBy(id, { hint, error } = {}) {
  if (error) return `${id}-error`;
  return hint ? `${id}-hint` : undefined;
}

/** The control, told which line describes it. */
function described(children, { id, describedBy, invalid, needsId }) {
  if (typeof children === 'function') return children({ id, describedBy, invalid });
  // A fragment takes no attributes, so it is drawn as given, like two elements.
  if (!React.isValidElement(children) || children.type === React.Fragment) return children;
  const givesId = needsId && !children.props.id;
  if (!describedBy && !invalid && !givesId) return children;
  return React.cloneElement(children, {
    // A box written with no id takes the field's, so the label still points at it.
    ...(givesId ? { id } : {}),
    ...(describedBy
      ? { 'aria-describedby': joinIds(children.props['aria-describedby'], describedBy) }
      : {}),
    ...(invalid ? { 'aria-invalid': true } : {}),
  });
}

export default function AdminField({
  id: givenId,
  label,
  beside,
  hint,
  error,
  wrap = false,
  plainLabel = false,
  className,
  labelClassName,
  hintClassName = HINT,
  errorClassName = ERROR,
  children,
}) {
  const madeUpId = useId();
  const id = givenId || madeUpId;
  const control = described(children, {
    id,
    describedBy: fieldDescribedBy(id, { hint, error }),
    invalid: error ? true : undefined,
    // A wrapping label points at nothing, so its box needs no id.
    needsId: !wrap,
  });
  // Inside a wrapping label a line is a span: a paragraph may not sit there.
  const Line = wrap ? 'span' : 'p';
  const lines = (
    <>
      {hint && !error && (
        <Line id={`${id}-hint`} className={cn(wrap && 'block', hintClassName)}>
          {hint}
        </Line>
      )}
      {error && (
        <Line id={`${id}-error`} role="alert" className={cn(wrap && 'block', errorClassName)}>
          {error}
        </Line>
      )}
    </>
  );
  if (wrap) {
    return (
      <label className={className}>
        <span className={labelClassName}>{label}</span>
        {control}
        {lines}
      </label>
    );
  }
  const heading = plainLabel ? (
    <label htmlFor={id} className={labelClassName}>
      {label}
    </label>
  ) : (
    <Label htmlFor={id} className={labelClassName}>
      {label}
    </Label>
  );
  return (
    <div className={className}>
      {beside ? (
        <div className="flex flex-wrap items-center gap-2">
          {heading}
          {beside}
        </div>
      ) : (
        heading
      )}
      {control}
      {lines}
    </div>
  );
}
