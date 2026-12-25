/**
 * The Submission deadline box on an application's Dates section: the line
 * under it says the date is the program's, or shows the program's date when
 * the box holds another, with a button that puts it in the box.
 */
import React, { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

import { DatesSection } from './WorkspaceSections';
import { workspaceForm } from './applicationForm';

const program = {
  id: 'program-example',
  name: 'Example Program',
  applicationWindow: { opens: null, closes: '2027-03-31', note: '' },
};

function Harness({ application }) {
  const [form, setForm] = useState(() => workspaceForm(application));
  const set = (key) => (value) => setForm((f) => ({ ...f, [key]: value }));
  return (
    <DatesSection
      form={form}
      set={set}
      setForm={setForm}
      application={application}
      program={program}
    />
  );
}

const box = () => screen.getByLabelText('Submission deadline');

describe('the Submission deadline box', () => {
  it('says the date is the program’s while the application follows it', () => {
    render(
      <Harness
        application={{
          id: 'a1',
          status: 'interested',
          submissionDeadline: '2027-03-31',
          deadlineFollowsProgram: true,
        }}
      />
    );
    expect(box()).toHaveValue('2027-03-31');
    expect(box()).toHaveAccessibleDescription(/It moves with the program until you type your own/);
    expect(screen.queryByRole('button', { name: 'Use the program’s date' })).toBeNull();
    // With no button, nothing is drawn after the line: no empty gap under it.
    expect(document.getElementById('application-submissionDeadline-hint').nextSibling).toBeNull();
  });

  it('shows the program’s date beside another date, and the button puts it in the box', () => {
    // As a server from before the rule answers: only the copy taken at the start.
    render(
      <Harness application={{ id: 'a1', status: 'interested', submissionDeadline: '2026-07-31' }} />
    );
    // The box is described by the line alone; the button sits outside it.
    expect(box()).toHaveAccessibleDescription('The program closes on 2027-03-31.');
    const button = screen.getByRole('button', { name: 'Use the program’s date' });
    expect(button.closest('p')).toBeNull();
    fireEvent.click(button);
    expect(box()).toHaveValue('2027-03-31');
    expect(screen.queryByRole('button', { name: 'Use the program’s date' })).toBeNull();
    // The button is gone; the focus is on the box it filled.
    expect(box()).toHaveFocus();
  });

  it('says nothing once the application is submitted', () => {
    render(
      <Harness application={{ id: 'a1', status: 'submitted', submissionDeadline: '2026-07-31' }} />
    );
    expect(screen.queryByText(/The program closes on/)).toBeNull();
  });
});
