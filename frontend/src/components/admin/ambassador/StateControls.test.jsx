/**
 * The state strip (StateControls.jsx): while typed changes are waiting, the
 * button that is held back names the line that says why, so a screen reader
 * reads "Save your changes first." with the button. With nothing waiting the
 * line is not drawn and the button names nothing.
 */
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { expectDescriptionsResolve } from '@/components/admin/shared/describedByChecks';
import StateControls from './StateControls';

const OPEN = {
  title: 'Example Program 2026',
  lifecycle: { model: 2, mode: 'application', moves: ['submitted'] },
};
const PROFILE = {
  title: 'Example Program 2026',
  lifecycle: { model: 2, mode: 'profile', canStartNew: true },
};
const draw = (application, dirty) =>
  render(<StateControls application={application} busy={false} dirty={dirty} onSave={vi.fn()} />);

describe('StateControls', () => {
  it.each([
    ['Confirm submitted', OPEN],
    ['Start a new application', PROFILE],
  ])('%s names why it is held back while changes are waiting', (name, application) => {
    const { container } = draw(application, true);
    const button = screen.getByRole('button', { name });
    expect(button).toBeDisabled();
    expect(button).toHaveAccessibleDescription('Save your changes first.');
    expectDescriptionsResolve(container);
  });

  it.each([
    ['Confirm submitted', OPEN],
    ['Start a new application', PROFILE],
  ])('%s names nothing when no change is waiting', (name, application) => {
    draw(application, false);
    expect(screen.getByRole('button', { name })).not.toHaveAttribute('aria-describedby');
    expect(screen.queryByText('Save your changes first.')).not.toBeInTheDocument();
  });
});
