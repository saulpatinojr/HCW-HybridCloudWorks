/** Status and “On your site” changed from a talk's row, saved at once. */
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { TalkRows } from './EventTables';
import { NOT_GOING_NEEDS_SERVER } from './useManualStatus';
import useQuickTalkEdit, { QUICK_EDIT_CHANGED } from './useQuickTalkEdit';

const postJSON = vi.fn();
vi.mock('@/lib/api', () => ({ postJSON: (...args) => postJSON(...args) }));
vi.mock('react-router', () => ({ Link: ({ children }) => <a href="/">{children}</a> }));

const refresh = vi.fn();
const stored = { refresh };
const ROW = {
  _docId: 'm1',
  _etag: '"v1"',
  eventName: 'Example Conf',
  status: 'idea',
  display: false,
};

function Harness({ editingId = null, row = ROW }) {
  const quick = useQuickTalkEdit(stored);
  const editor = {
    editingId,
    quick,
    startEdit: vi.fn(),
    requestRemove: vi.fn(),
    busyIds: new Set(),
  };
  return (
    <>
      {quick.error && <p role="alert">{quick.error}</p>}
      <TalkRows label="Talks" rows={[row]} editor={editor} />
    </>
  );
}
const status = () => screen.getByRole('combobox', { name: 'Status of Example Conf' });

beforeEach(() => {
  vi.clearAllMocks();
  refresh.mockResolvedValue(undefined);
  postJSON.mockResolvedValue({ ok: true });
});

describe('the row’s own controls', () => {
  it('shows the new status at once and sends only that field, with the version read', async () => {
    let finish;
    postJSON.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    render(<Harness />);
    fireEvent.change(status(), { target: { value: 'accepted' } });
    expect(status()).toHaveValue('accepted');
    // Busy, but still focusable, and no second choice is taken.
    expect(status()).toHaveAttribute('aria-disabled', 'true');
    fireEvent.change(status(), { target: { value: 'declined' } });
    expect(postJSON).toHaveBeenCalledTimes(1);
    expect(postJSON).toHaveBeenCalledWith('upsertSpeakerEvent', {
      docId: 'm1',
      data: { status: 'accepted' },
      merge: true,
      ifMatch: '"v1"',
    });
    await act(async () => finish({ ok: true }));
    await waitFor(() => expect(status()).not.toHaveAttribute('aria-disabled'));
    expect(refresh).toHaveBeenCalled();
  });

  it('puts the talk on the site with one press', async () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: /^Off your site: Example Conf/ }));
    expect(postJSON.mock.calls[0][1].data).toEqual({ display: true });
    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });

  it('goes back to the stored value and says why when the save is refused', async () => {
    postJSON.mockRejectedValue(Object.assign(new Error('x'), { status: 412 }));
    render(<Harness />);
    fireEvent.change(status(), { target: { value: 'declined' } });
    expect(await screen.findByRole('alert')).toHaveTextContent(QUICK_EDIT_CHANGED);
    await waitFor(() => expect(status()).toHaveValue('idea'));
  });

  it('says Not going needs the server deploy when an older server refuses it', async () => {
    postJSON.mockRejectedValue(Object.assign(new Error('x'), { status: 400 }));
    render(<Harness />);
    fireEvent.change(status(), { target: { value: 'not_going' } });
    expect(await screen.findByRole('alert')).toHaveTextContent(NOT_GOING_NEEDS_SERVER);
    await waitFor(() => expect(status()).toHaveValue('idea'));
  });

  it('saves only the status the arrow keys stop at, on Enter, and none on Escape', () => {
    render(<Harness />);
    const step = (value) => {
      fireEvent.keyDown(status(), { key: 'ArrowDown' });
      fireEvent.change(status(), { target: { value } });
    };
    step('proposed');
    fireEvent.keyDown(status(), { key: 'Escape' });
    expect(status()).toHaveValue('idea');
    step('proposed');
    step('accepted');
    expect(postJSON).not.toHaveBeenCalled();
    fireEvent.keyDown(status(), { key: 'Enter' });
    expect(postJSON).toHaveBeenCalledTimes(1);
    expect(postJSON.mock.calls[0][1].data).toEqual({ status: 'accepted' });
  });

  it('separates a merged entry from its row, whatever its status', async () => {
    const mergedFrom = [{ source: 'community-days', id: 'd1', title: 'Example Day' }];
    render(<Harness row={{ ...ROW, status: 'accepted', mergedFrom }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Separate Example Conf from Example Day' }));
    expect(postJSON.mock.calls[0][1].data).toEqual({ mergedFrom: [] });
    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });

  it('waits while the talk’s own form is open', () => {
    render(<Harness editingId="m1" />);
    expect(status()).toBeDisabled();
    expect(screen.getByRole('button', { name: /^Off your site: Example Conf/ })).toBeDisabled();
  });
});
