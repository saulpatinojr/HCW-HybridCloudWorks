/**
 * A program's checklist: what a save may send, what is stored, and what the
 * routes answer. The program here is made up.
 */
import { describe, expect, it } from 'vitest';
import { CHECKLIST_MAX, LABEL_MAX, checkChecklist } from './checklist-rule.js';
import { DEFAULT_PROGRAMS, SUPERSEDED_SEED_VALUES } from './programs.js';
import { seedBackfillFor } from './seeding.js';
import { validateProgram } from './validate.js';

const patch = (checklist) => validateProgram({ checklist }, { partial: true });

describe('the checklist rule', () => {
  it('keeps the id, the label and the mark, trimmed, in the order sent', () => {
    expect(
      patch([
        { id: ' first ', label: ' First step ', done: true },
        { id: 'second', label: 'Second step', done: false, extra: 'dropped' },
      ])
    ).toEqual({
      value: {
        checklist: [
          { id: 'first', label: 'First step', done: true },
          { id: 'second', label: 'Second step', done: false },
        ],
      },
    });
  });

  it('counts an item as done only when it was sent as true', () => {
    const marks = [undefined, null, 'true', 1, false, true];
    const { value } = checkChecklist(marks.map((done, i) => ({ label: `Step ${i}`, done })));
    expect(value.map((item) => item.done)).toEqual([false, false, false, false, false, true]);
  });

  it('gives an item without an id the first free one', () => {
    const { value } = checkChecklist([
      { label: 'New step' },
      { id: 'item-1', label: 'Kept step' },
      { label: 'Another new step' },
    ]);
    expect(value.map((item) => item.id)).toEqual(['item-2', 'item-1', 'item-3']);
  });

  it('clears the list for null, an empty value or an empty list', () => {
    for (const empty of [null, '', []]) expect(patch(empty)).toEqual({ value: { checklist: [] } });
  });

  it('leaves the field out of a save that does not send it', () => {
    expect(validateProgram({ name: 'Example Program' }).value).not.toHaveProperty('checklist');
  });

  it('refuses a value that is not a list, an odd item, a blank label and a repeated id', () => {
    expect(patch({ label: 'x' }).error).toBe('checklist must be an array');
    expect(patch([{ label: 'x' }, 'y']).error).toBe('checklist[1] must be an object');
    expect(patch([{ id: 'a', label: '  ' }]).error).toBe('checklist[0].label is required');
    expect(
      patch([
        { id: 'a', label: 'One' },
        { id: 'a', label: 'Two' },
      ]).error
    ).toBe('checklist[1].id repeats an earlier one');
  });

  it('takes a full list and refuses one more, never cutting it', () => {
    const items = (n) => Array.from({ length: n }, (_, i) => ({ label: `Step ${i}` }));
    expect(checkChecklist(items(CHECKLIST_MAX)).value).toHaveLength(CHECKLIST_MAX);
    expect(checkChecklist(items(CHECKLIST_MAX + 1)).error).toBe(
      `checklist must hold at most ${CHECKLIST_MAX} items`
    );
  });

  it('takes a label at its longest and refuses one character more, never cutting it', () => {
    const longest = 'x'.repeat(LABEL_MAX);
    expect(checkChecklist([{ label: ` ${longest} ` }]).value[0].label).toBe(longest);
    expect(checkChecklist([{ label: `${longest}x` }]).error).toBe(
      `checklist[0].label must be at most ${LABEL_MAX} characters`
    );
  });
});

describe('the seed that ships with a checklist', () => {
  const [seed, ...others] = DEFAULT_PROGRAMS.filter((program) => program.checklist);

  it('is one seed, with items the rule stores exactly as written', () => {
    expect(others).toEqual([]);
    expect(checkChecklist(seed.checklist)).toEqual({ value: seed.checklist });
  });

  it('has six items done and eight open', () => {
    expect(seed.checklist.filter((item) => item.done)).toHaveLength(6);
    expect(seed.checklist.filter((item) => !item.done)).toHaveLength(8);
  });

  it('gives a stored, unedited row the program’s own name and page, and leaves its ticks and the owner’s words alone', () => {
    const [step] = SUPERSEDED_SEED_VALUES[seed.id].revisions;
    const ticked = seed.checklist.map((item) => ({ ...item, done: true }));
    const stored = { ...seed, ...step.fields, checklist: ticked, seeded: true };
    const { name, provider, description, applicationUrl } = seed;
    const filled = seedBackfillFor(stored, seed);
    expect(filled).toEqual({ name, provider, description, applicationUrl, seedRevision: 2 });
    expect(seedBackfillFor({ ...stored, ...filled }, seed)).toBeNull();
    expect(seedBackfillFor({ ...stored, name: 'My own name' }, seed)).not.toHaveProperty('name');
  });
});
