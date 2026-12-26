/**
 * The talk form names each hint as the description of its box, and each
 * list's line as the description of the list (`aria-describedby`), so a
 * screen reader reads the hint with what it is about. The form is drawn with
 * its real editor (useEventEditor), as EventForm.picks.test.jsx does.
 */
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

vi.mock('@/lib/api', () => ({ postJSON: vi.fn(), getJSON: vi.fn() }));
vi.mock('./TalkPipeline', () => ({ default: () => null }));

const { default: EventForm } = await import('./EventForm');
const { default: useEventEditor } = await import('./useEventEditor');
const { speakingStatusInfo } = await import('./eventModel');

const STORED = { refresh: vi.fn(async () => {}) };

function Harness() {
  const editor = useEventEditor(STORED);
  if (!editor.isOpen) {
    return (
      <button type="button" onClick={editor.openManual}>
        Add a talk
      </button>
    );
  }
  return <EventForm editor={editor} />;
}

function openForm() {
  const view = render(<Harness />);
  fireEvent.click(screen.getByRole('button', { name: 'Add a talk' }));
  return view;
}

describe('the talk form and its hints', () => {
  it('describes a text box by the hint under it', () => {
    openForm();
    const box = screen.getByLabelText('CFP deadline');
    expect(box).toHaveAccessibleDescription(
      'When the call for papers closes; the Calendar reads it.'
    );
  });

  it('describes the Status pull-down by what the chosen status means', () => {
    openForm();
    const status = screen.getByLabelText('Status');
    expect(speakingStatusInfo(status.value).help).toBeTruthy();
    expect(status).toHaveAccessibleDescription(speakingStatusInfo(status.value).help);
  });

  it('describes each list by the line under its name', () => {
    openForm();
    expect(screen.getByRole('group', { name: 'Evidence' })).toHaveAccessibleDescription(
      'Links that prove the engagement — the Ambassador page imports them.'
    );
    expect(screen.getByRole('group', { name: 'Sessions' })).toHaveAccessibleDescription(
      /^Each talk given at this event/
    );
  });

  it('leaves no hint that nothing names, and names none on a box without a hint', () => {
    const { container } = openForm();
    const hints = [...container.querySelectorAll('[id$="-hint"]')];
    expect(hints.length).toBeGreaterThan(3);
    for (const hint of hints) {
      expect(container.querySelector(`[aria-describedby~="${hint.id}"]`)).not.toBeNull();
    }
    expect(screen.getByLabelText('Description')).not.toHaveAttribute('aria-describedby');
  });
});
