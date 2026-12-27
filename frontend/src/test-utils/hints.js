/**
 * For a form's own test: every hint and error line a field draws is named by
 * a control, so a screen reader reads it with the box.
 *
 * `AdminField` gives each line an id that ends in `-hint` or `-error`. This
 * finds every such line under `container` and returns the ones that no
 * control names in `aria-describedby`, as their text. A form's test expects
 * the answer to be empty, and so fails when a field is given a hint and its
 * control is not told (a control written inside a wrapper, say).
 */
const CONTROLS = 'input, select, textarea, button, [role], [tabindex], fieldset';

export function unnamedLines(container) {
  const named = new Set(
    [...container.querySelectorAll('[aria-describedby]')]
      .filter((element) => element.matches(CONTROLS))
      .flatMap((element) => element.getAttribute('aria-describedby').split(/\s+/))
  );
  return [...container.querySelectorAll('[id$="-hint"], [id$="-error"]')]
    .filter((line) => !named.has(line.id))
    .map((line) => line.textContent);
}

/** Every id a control names in `aria-describedby` that is not on the page, as `id`s. */
export function danglingDescriptions(container) {
  return [...container.querySelectorAll('[aria-describedby]')]
    .flatMap((element) => element.getAttribute('aria-describedby').split(/\s+/))
    .filter((id) => id && !container.ownerDocument.getElementById(id));
}
