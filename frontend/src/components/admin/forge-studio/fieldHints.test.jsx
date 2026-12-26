/**
 * The Forge Studio brief and queue forms name each hint as its box's
 * description (`aria-describedby`), so a screen reader reads the hint with
 * the box.
 */
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

vi.mock('@/lib/api', () => ({ getJSON: vi.fn(async () => ({ value: null })) }));

const { default: BriefTab } = await import('./BriefTab');
const { QueueFields } = await import('./QueueTab');
const { EMPTY_BRIEF } = await import('./brief');
const { EMPTY_QUEUE_FORM } = await import('./queueModel');

const noop = () => {};

/** Every line whose id ends in "-hint" is named by a control on the page. */
function expectEveryHintNamed(container, atLeast) {
  const hints = [...container.querySelectorAll('[id$="-hint"]')];
  expect(hints.length).toBeGreaterThanOrEqual(atLeast);
  for (const hint of hints) {
    expect(container.querySelector(`[aria-describedby~="${hint.id}"]`)).not.toBeNull();
  }
}

describe('the brief form and its hints', () => {
  const draw = () =>
    render(
      <BriefTab
        session={{
          brief: { ...EMPTY_BRIEF },
          title: '',
          setBrief: noop,
          setBriefFields: noop,
          setTitle: noop,
          doc: null,
        }}
        onBack={noop}
        onNext={noop}
      />
    );

  it('describes a box by the hint under it', () => {
    draw();
    expect(screen.getByLabelText('Working title')).toHaveAccessibleDescription(
      'The draft is created with this title; the AI can suggest better ones later.'
    );
    expect(screen.getByLabelText('Calls to action')).toHaveAccessibleDescription('One per line.');
  });

  it('leaves no hint that no box names, and names none where there is no hint', () => {
    const { container } = draw();
    expectEveryHintNamed(container, 6);
    expect(screen.getByLabelText('Key message')).not.toHaveAttribute('aria-describedby');
  });
});

describe('the queue fields and their hints', () => {
  const draw = (many) =>
    render(<QueueFields form={{ ...EMPTY_QUEUE_FORM }} setField={noop} many={many} />);

  it('describes a box by its own hint when one entry is chosen', () => {
    const { container } = draw(false);
    expect(screen.getByLabelText('Must cover')).toHaveAccessibleDescription(
      'One per line or comma-separated.'
    );
    // With one entry these boxes have no hint, so they name no line.
    expect(screen.getByLabelText('Objective')).not.toHaveAttribute('aria-describedby');
    expectEveryHintNamed(container, 5);
  });

  it('describes every box by the "blank leaves it" line when several are chosen', () => {
    const { container } = draw(true);
    for (const label of ['Objective', 'Audience', 'Key message', 'Related campaign', 'Sources']) {
      expect(screen.getByLabelText(label)).toHaveAccessibleDescription(
        'Blank leaves each entry as it is.'
      );
    }
    expectEveryHintNamed(container, 10);
  });
});
