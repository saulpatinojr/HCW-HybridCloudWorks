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
const NOTHING = 'Nothing is rejected, so there is nothing to delete.';
const ROLE_REASON = 'Deleting rejected content needs the publisher role.';

/** The button for someone signed in with `role`, on `statusFilter`, with `totalCount` items. */
function renderButton({
  role = 'publisher',
  statusFilter = 'needs_review',
  totalCount = 3,
  loading = false,
  listFailed = false,
  narrowed = false,
  shownCount = 0,
  busy = false,
} = {}) {
  const onDelete = vi.fn();
  render(
    <AdminRoleProvider value={role}>
      <DeleteRejectedNow
        statusFilter={statusFilter}
        totalCount={totalCount}
        loading={loading}
        listFailed={listFailed}
        narrowed={narrowed}
        shownCount={shownCount}
        busy={busy}
        onDelete={onDelete}
      />
    </AdminRoleProvider>
  );
  return { onDelete, button: screen.getByRole('button', { name: 'Delete Rejected Now' }) };
}

describe('Delete Rejected Now', () => {
  it('with other filters narrowed and nothing matching, says so and not that nothing is rejected', () => {
    const { button } = renderButton({
      statusFilter: 'rejected',
      // Rejected items of other kinds exist (the count is by status only),
      // but none matches the narrowed filters, so none is shown.
      totalCount: 4,
      shownCount: 0,
      narrowed: true,
    });
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).toHaveAccessibleDescription(
      'No rejected item in the list shown matches these filters. Set the other filters to All to see and delete every rejected item.'
    );
    expect(screen.queryByText(NOTHING)).toBeNull();
  });

  it('with other filters narrowed and items showing, can be pressed and says it deletes every rejected item', () => {
    const { button, onDelete } = renderButton({
      statusFilter: 'rejected',
      totalCount: 6,
      shownCount: 2,
      narrowed: true,
    });
    expect(button).not.toHaveAttribute('aria-disabled');
    expect(button).toHaveAccessibleDescription(
      'This deletes every rejected item, not only the ones these filters show.'
    );
    fireEvent.click(button);
    expect(onDelete).toHaveBeenCalledTimes(1);
  });

  it('stays off and says why when the Rejected list could not be read, even with a count from before (#2064)', () => {
    const { button, onDelete } = renderButton({
      statusFilter: 'rejected',
      totalCount: 5,
      listFailed: true,
    });
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).toHaveAccessibleDescription(
      'The rejected list could not be read. Refresh the page first.'
    );
    fireEvent.click(button);
    expect(onDelete).not.toHaveBeenCalled();
  });

  it('stays off while the Rejected list is loading, even with a count from before (#2064)', () => {
    const { button, onDelete } = renderButton({
      statusFilter: 'rejected',
      totalCount: 5,
      loading: true,
    });
    expect(button).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(button);
    expect(onDelete).not.toHaveBeenCalled();
    // Nothing to explain while it loads; the list arrives in a moment.
    expect(screen.queryByText(NOTHING)).toBeNull();
    expect(screen.queryByText(HINT)).toBeNull();
  });

  it.each(['needs_review', 'approved', 'published_live'])(
    'on the %s filter, can be reached with Tab, says to switch to Rejected first, and a press does nothing',
    (statusFilter) => {
      const { button, onDelete } = renderButton({ statusFilter });
      // Off, but still in the Tab order: the browser's own `disabled` would
      // take it out, and its reason would never be read on focus.
      expect(button).toHaveAttribute('aria-disabled', 'true');
      expect(button).not.toBeDisabled();
      button.focus();
      expect(button).toHaveFocus();
      const hint = screen.getByText(HINT);
      expect(hint).toBeVisible();
      expect(button).toHaveAttribute('aria-describedby', hint.id);
      expect(button).toHaveAccessibleDescription(HINT);
      fireEvent.click(button);
      expect(onDelete).not.toHaveBeenCalled();
    }
  );

  it('on the Rejected filter with items, works as before and shows no reason', () => {
    const { button, onDelete } = renderButton({ statusFilter: 'rejected' });
    expect(button).toBeEnabled();
    expect(button).not.toHaveAttribute('aria-disabled');
    expect(screen.queryByText(HINT)).not.toBeInTheDocument();
    expect(button).not.toHaveAttribute('aria-describedby');
    fireEvent.click(button);
    expect(onDelete).toHaveBeenCalledTimes(1);
  });

  it('on the Rejected filter with nothing rejected, says so once the list has loaded, and a press does nothing', () => {
    const { button, onDelete } = renderButton({ statusFilter: 'rejected', totalCount: 0 });
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).not.toBeDisabled();
    expect(button).toHaveAccessibleDescription(NOTHING);
    expect(screen.getByText(NOTHING)).toBeVisible();
    expect(screen.queryByText(HINT)).not.toBeInTheDocument();
    fireEvent.click(button);
    expect(onDelete).not.toHaveBeenCalled();
  });

  it('does not say nothing is rejected while the Rejected list is still loading', () => {
    const { button, onDelete } = renderButton({
      statusFilter: 'rejected',
      totalCount: 0,
      loading: true,
    });
    expect(screen.queryByText(NOTHING)).not.toBeInTheDocument();
    expect(button).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(button);
    expect(onDelete).not.toHaveBeenCalled();
  });

  it('takes the browser’s own disabled while a delete is running', () => {
    const { button } = renderButton({ statusFilter: 'rejected', busy: true });
    expect(button).toBeDisabled();
    expect(screen.queryByText(HINT)).not.toBeInTheDocument();
    expect(screen.queryByText(NOTHING)).not.toBeInTheDocument();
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
