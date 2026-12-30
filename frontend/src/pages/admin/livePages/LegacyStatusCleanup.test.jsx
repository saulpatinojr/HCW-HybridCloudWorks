/**
 * The old-label clean-up on Live pages: the button runs a dry run, the list
 * is shown before anything changes, the apply is a second press, and a server
 * that does not have the route yet is said plainly.
 */
import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import LegacyStatusCleanup from './LegacyStatusCleanup';
import { AdminRoleProvider } from '@/hooks/useAdminRole';
import {
  NOT_LIVE_YET,
  alreadyCleanText,
  appliedText,
  cleanupRows,
  failureText,
  foundText,
} from './legacyStatusCleanupModel';

const postJSON = vi.fn();
vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal()),
  postJSON: (...args) => postJSON(...args),
}));

const dryRun = (over = {}) => ({
  success: true,
  dryRun: true,
  found: 2,
  alreadyClean: 21,
  capReached: false,
  items: [
    { id: 'a', title: 'First piece', type: 'blog', legacyStatus: 'Draft' },
    { id: 'b', title: '', slug: 'second-piece', type: 'framework', legacyStatus: 'Archived' },
  ],
  ...over,
});

const openDialog = () =>
  fireEvent.click(screen.getByRole('button', { name: 'Clean old status labels' }));

beforeEach(() => {
  postJSON.mockReset();
});

describe('the wording', () => {
  it('says the route is not live yet on a 404, and passes any other reason on', () => {
    expect(failureText({ status: 404, message: 'Not Found' })).toBe(NOT_LIVE_YET);
    expect(failureText({ status: 403, message: 'Forbidden for your role.' })).toBe(
      'Forbidden for your role.'
    );
    // An apply never promises that nothing was changed.
    expect(failureText({ status: 404, message: 'Not Found' }, { applying: true })).toBe(
      'Not Found Some pieces may already be changed. Run the check again to see what is left.'
    );
    expect(failureText({ status: 500, message: 'It failed.' }, { applying: true })).toMatch(
      /^It failed\. Some pieces may already be changed\./
    );
    // A refusal for sign-in or role comes before any write, so it is shown as it is.
    expect(failureText({ status: 403, message: 'Needs publisher.' }, { applying: true })).toBe(
      'Needs publisher.'
    );
    expect(failureText({ status: 401, message: 'Sign in again.' }, { applying: true })).toBe(
      'Sign in again.'
    );
    expect(failureText(undefined)).toBe('The request failed.');
  });

  it('counts in ordinary words, and says not known for a count the server could not take', () => {
    expect(foundText({ found: 0 })).toMatch(/nothing to clean/);
    expect(foundText({ found: 0, capReached: true })).toBe(
      'None found among the pieces checked so far.'
    );
    expect(foundText({ found: 1 })).toBe('1 published piece carries an old status label.');
    expect(foundText({ found: 3 })).toBe('3 published pieces carry an old status label.');
    expect(alreadyCleanText({ alreadyClean: 1 })).toBe('Already clean: 1 piece.');
    expect(alreadyCleanText({ alreadyClean: null })).toBe('Already clean: not known.');
    expect(alreadyCleanText({})).toBe('Already clean: not known.');
    expect(appliedText({ changed: 2, skipped: 0 })).toBe('Removed the old label from 2 pieces.');
    expect(appliedText({ changed: 1, skipped: 1 })).toMatch(/Skipped 1 .* take it\.$/);
  });

  it('draws a row for whatever the server sent, and none for no list', () => {
    expect(cleanupRows(undefined)).toEqual([]);
    expect(cleanupRows({ items: 'nope' })).toEqual([]);
    expect(cleanupRows(dryRun()).map((row) => row.title)).toEqual(['First piece', 'second-piece']);
    expect(cleanupRows({ items: [{}] })[0]).toMatchObject({ key: '0', title: 'Untitled piece' });
  });
});

describe('LegacyStatusCleanup', () => {
  it('runs a dry run when opened, lists the pieces, and changes nothing until asked', async () => {
    postJSON.mockResolvedValueOnce(dryRun());
    render(<LegacyStatusCleanup />);
    expect(postJSON).not.toHaveBeenCalled();
    openDialog();
    expect(postJSON).toHaveBeenCalledWith('cleanLegacyStatusLabels', {});
    const list = await screen.findByRole('list', { name: 'Pieces with an old status label' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
    expect(within(list).getByText('First piece')).toBeInTheDocument();
    expect(screen.getByText('2 published pieces carry an old status label.')).toBeInTheDocument();
    expect(screen.getByText('Already clean: 21 pieces.')).toBeInTheDocument();
    expect(postJSON).toHaveBeenCalledTimes(1);
  });

  it('lets a long title wrap inside the box, and never lets the list set the box’s width', async () => {
    // Fails if: a title goes back to one cut line, or the list or its block
    // loses the rule that keeps it to the box's width (the owner's report of
    // 2026-12-18; e2e/legacy-status-cleanup.spec.js measures it in a browser).
    postJSON.mockResolvedValueOnce(dryRun());
    render(<LegacyStatusCleanup />);
    openDialog();
    const list = await screen.findByRole('list', { name: 'Pieces with an old status label' });
    expect(list).toHaveClass('min-w-0');
    expect(list.parentElement).toHaveClass('min-w-0');
    const [title] = within(list).getAllByTestId('cleanup-row-title');
    expect(title).toHaveClass('min-w-0', 'break-words');
    expect(title).not.toHaveClass('truncate');
  });

  it('applies on the second press, once, and shows what was changed', async () => {
    let finish;
    postJSON.mockResolvedValueOnce(dryRun()).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        })
    );
    render(<LegacyStatusCleanup />);
    openDialog();
    const remove = await screen.findByRole('button', { name: 'Remove the labels' });
    fireEvent.click(remove);
    fireEvent.click(remove);
    expect(postJSON).toHaveBeenCalledTimes(2);
    expect(postJSON).toHaveBeenLastCalledWith('cleanLegacyStatusLabels', { apply: true });
    expect(screen.getByRole('status')).toHaveTextContent(
      /^Removing the labels… This box stays open/
    );
    // The dialog stays open while the request is out.
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    finish({
      success: true,
      dryRun: false,
      found: 2,
      changed: 1,
      skipped: 1,
      items: [
        { id: 'a', title: 'First piece', legacyStatus: 'Draft', outcome: 'changed' },
        { id: 'b', title: 'Second', legacyStatus: 'Archived', outcome: 'skipped' },
      ],
    });
    expect(await screen.findByText(/Removed the old label from 1 piece\./)).toBeInTheDocument();
    expect(screen.getByText('Draft: removed')).toBeInTheDocument();
    expect(screen.getByText('Archived: skipped, saved meanwhile')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Remove the labels' })).not.toBeInTheDocument();
  });

  it('offers no apply when nothing was found', async () => {
    postJSON.mockResolvedValueOnce(dryRun({ found: 0, items: [] }));
    render(<LegacyStatusCleanup />);
    openDialog();
    expect(await screen.findByText(/nothing to clean/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Remove the labels' })).not.toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Pieces with an old status label' })).toBeNull();
  });

  it('says not known and that more may be left when the server stopped at its limit', async () => {
    postJSON.mockResolvedValueOnce(dryRun({ alreadyClean: null, capReached: true }));
    render(<LegacyStatusCleanup />);
    openDialog();
    expect(await screen.findByText('Already clean: not known.')).toBeInTheDocument();
    expect(screen.getByText(/More pieces may be left/)).toBeInTheDocument();
  });

  it('says the server update is not live yet when the route answers 404, and can check again', async () => {
    postJSON
      .mockRejectedValueOnce(Object.assign(new Error('Not Found'), { status: 404 }))
      .mockResolvedValueOnce(dryRun());
    render(<LegacyStatusCleanup />);
    openDialog();
    expect(await screen.findByRole('alert')).toHaveTextContent(NOT_LIVE_YET);
    expect(screen.queryByRole('button', { name: 'Remove the labels' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Check again' }));
    expect(await screen.findByRole('button', { name: 'Remove the labels' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('says some pieces may be changed when the apply itself fails, and offers no second apply', async () => {
    postJSON
      .mockResolvedValueOnce(dryRun())
      .mockRejectedValueOnce(
        Object.assign(new Error('Failed to clean the old status labels'), { status: 500 })
      );
    render(<LegacyStatusCleanup />);
    openDialog();
    fireEvent.click(await screen.findByRole('button', { name: 'Remove the labels' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Failed to clean the old status labels Some pieces may already be changed. Run the check again to see what is left.'
    );
    expect(screen.queryByRole('button', { name: 'Remove the labels' })).not.toBeInTheDocument();
  });

  it('shows the server’s own sentence when the role is refused', async () => {
    postJSON.mockRejectedValueOnce(
      Object.assign(new Error('This action needs the publisher role.'), { status: 403 })
    );
    render(<LegacyStatusCleanup />);
    openDialog();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'This action needs the publisher role.'
    );
  });

  it('is switched off below the publisher role, and sends nothing when pressed', () => {
    render(
      <AdminRoleProvider value="editor">
        <LegacyStatusCleanup />
      </AdminRoleProvider>
    );
    openDialog();
    expect(postJSON).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('works for a publisher', async () => {
    postJSON.mockResolvedValueOnce(dryRun());
    render(
      <AdminRoleProvider value="publisher">
        <LegacyStatusCleanup />
      </AdminRoleProvider>
    );
    openDialog();
    expect(await screen.findByRole('button', { name: 'Remove the labels' })).toBeInTheDocument();
  });

  it('closes when nothing is in flight, and a reopen checks afresh', async () => {
    postJSON.mockResolvedValue(dryRun());
    render(<LegacyStatusCleanup />);
    openDialog();
    await screen.findByRole('button', { name: 'Remove the labels' });
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    openDialog();
    await screen.findByRole('button', { name: 'Remove the labels' });
    expect(postJSON).toHaveBeenCalledTimes(2);
  });
});
