/**
 * Checks a form's tests share, about `aria-describedby` (the attribute by
 * which a control names the lines a screen reader reads with it).
 */
import { expect } from 'vitest';

/** Every id a control names as its description is on the page. */
export function expectDescriptionsResolve(container) {
  const named = [...container.querySelectorAll('[aria-describedby]')];
  for (const control of named) {
    for (const id of control.getAttribute('aria-describedby').split(/\s+/).filter(Boolean)) {
      expect(
        container.ownerDocument.getElementById(id),
        `no element with id "${id}"`
      ).not.toBeNull();
    }
  }
  return named.length;
}

/**
 * Every hint line found by `selector` has an id that some control names, and
 * there are at least `atLeast` of them (so an empty match cannot pass).
 */
export function expectEveryHintNamed(container, { selector = '[id$="-hint"]', atLeast = 1 } = {}) {
  const hints = [...container.querySelectorAll(selector)];
  expect(hints.length).toBeGreaterThanOrEqual(atLeast);
  for (const hint of hints) {
    expect(hint.id, `a hint line has no id: "${hint.textContent}"`).toBeTruthy();
    const named = [...container.querySelectorAll('[aria-describedby]')].some((control) =>
      control.getAttribute('aria-describedby').split(/\s+/).includes(hint.id)
    );
    expect(named, `no control names the hint "${hint.textContent}"`).toBe(true);
  }
  expectDescriptionsResolve(container);
}
