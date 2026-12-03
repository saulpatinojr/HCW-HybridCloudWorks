/**
 * Review Queue's Delete Rejected Now says why it cannot be pressed (#2064).
 *
 * The button works only while the Rejected filter is on. On any other filter
 * it was switched off with no word of why, and the message written to explain
 * it could never show. Now a line under the button says what to do, and the
 * button names that line, so a screen reader reads the two together.
 */
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { AdminRoleProvider } from '@/hooks/useAdminRole';
import DeleteRejectedNow from './DeleteRejectedNow';

const HINT = 'Switch the status filter to Rejected first.';
const ROLE_REASON = 'Deleting rejected content needs the publisher role.';

/** The button for someone signed in with `role`, on `statusFilter`, with `totalCount` items. */
function renderButton({
  role = 'publisher',
  statusFilter = 'needs_review',
  totalCount = 3,
  busy = false,
} = {}) {
  const onDelete = vi.fn();
  render(
    <AdminRoleProvider value={role}>
      <DeleteRejectedNow
        statusFilter={statusFilter}
        totalCount={totalCount}
        busy={busy}
        onDelete={onDelete}
      />
    </AdminRoleProvider>
  );
  return { onDelete, button: screen.getByRole('button', { name: 'Delete Rejected Now' }) };
}

describe('Delete Rejected Now', () => {
  it.each(['needs_review', 'approved', 'published_live'])(
    'on the %s filter, is switched off and says to switch to Rejected first',
    (statusFilter) => {
      const { button, onDelete } = renderButton({ statusFilter });
      expect(button).toBeDisabled();
      const hint = screen.getByText(HINT);
      expect(hint).toBeVisible();
      // Tied to the button, so the reason is read with it.
      expect(button).toHaveAttribute('aria-describedby', hint.id);
      expect(button).toHaveAccessibleDescription(HINT);
      fireEvent.click(button);
      expect(onDelete).not.toHaveBeenCalled();
    }
  );

  it('on the Rejected filter, works as before and shows no reason', () => {
    const { button, onDelete } = renderButton({ statusFilter: 'rejected' });
    expect(button).toBeEnabled();
    expect(screen.queryByText(HINT)).not.toBeInTheDocument();
    expect(button).not.toHaveAttribute('aria-describedby');
    fireEvent.click(button);
    expect(onDelete).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['there is nothing to delete', { totalCount: 0 }],
    ['a delete is running', { busy: true }],
  ])('stays switched off on the Rejected filter while %s', (_, props) => {
    const { button } = renderButton({ statusFilter: 'rejected', ...props });
    expect(button).toBeDisabled();
    // The filter is not the reason here, so the filter line is not shown.
    expect(screen.queryByText(HINT)).not.toBeInTheDocument();
  });

  it('below publisher, gives the role as the reason and leaves the filter line out', () => {
    const { button, onDelete } = renderButton({ role: 'editor' });
    // Switching the filter would not help an editor, so only the role is named.
    expect(screen.queryByText(HINT)).not.toBeInTheDocument();
    const reason = screen.getByText(ROLE_REASON);
    expect(button).toHaveAttribute('aria-describedby', reason.id);
    fireEvent.click(button);
    expect(onDelete).not.toHaveBeenCalled();
  });

  it('below publisher on the Rejected filter, is still switched off by the role', () => {
    const { button, onDelete } = renderButton({ role: 'editor', statusFilter: 'rejected' });
    expect(button).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(button);
    expect(onDelete).not.toHaveBeenCalled();
  });

  it('with no role known, shows the filter reason as it would to a publisher', () => {
    const onDelete = vi.fn();
    render(
      <DeleteRejectedNow
        statusFilter="needs_review"
        totalCount={3}
        busy={false}
        onDelete={onDelete}
      />
    );
    expect(screen.getByRole('button', { name: 'Delete Rejected Now' })).toHaveAccessibleDescription(
      HINT
    );
  });
});
