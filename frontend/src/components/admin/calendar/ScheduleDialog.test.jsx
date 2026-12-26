/**
 * The schedule box: the Content pull-down names the line that says why it is
 * empty, so a screen reader reads it with the pull-down, and names nothing
 * when the line is not drawn.
 */
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { expectDescriptionsResolve } from '@/components/admin/shared/describedByChecks';
import ScheduleDialog from './ScheduleDialog';

const show = (choices) =>
  render(<ScheduleDialog open choices={choices} onSubmit={vi.fn()} onClose={vi.fn()} />);

describe('ScheduleDialog', () => {
  it('reads the empty-list line out with the Content pull-down', () => {
    show([]);
    expect(screen.getByLabelText('Content')).toHaveAccessibleDescription(
      'Nothing is approved and unscheduled. Approve content on the Review Queue first.'
    );
    expectDescriptionsResolve(document.body);
  });

  it('names no line when there is content to choose', () => {
    show([{ id: 'c1', Title: 'Made-up title' }]);
    expect(screen.getByLabelText('Content')).not.toHaveAttribute('aria-describedby');
    expectDescriptionsResolve(document.body);
  });
});
