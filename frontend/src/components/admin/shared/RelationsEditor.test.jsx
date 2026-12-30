/**
 * RelationsEditor, a piece's related records with their own Save. What must
 * hold: nothing is sent until Save is pressed; Save sends references and
 * nothing else; a failed save says so and keeps the edit; and a server that
 * answers the list without names does not wipe the names already on screen.
 */
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const postJSON = vi.fn();
vi.mock('@/lib/api', () => ({ getJSON: vi.fn(), postJSON: (...args) => postJSON(...args) }));

const {
  default: RelationsEditor,
  CHANGED_ELSEWHERE,
  SAVED_TEXT,
  SAVE_FAILED,
  SAVE_LABEL,
  withKnownNames,
} = await import('./RelationsEditor');
const { NOT_NAMED } = await import('./RelationsField');

const LAB = {
  source: 'labs',
  id: 'example-lab',
  title: 'Example lab',
  url: 'https://example.com/labs/example-lab',
  found: true,
};
const CERT = {
  source: 'certifications',
  id: 'example-cert',
  title: 'Example certification',
  url: null,
  found: true,
};

const saveButton = () => screen.getByRole('button', { name: SAVE_LABEL });
const remove = (name) => fireEvent.click(screen.getByRole('button', { name: `Remove ${name}` }));

beforeEach(() => {
  postJSON.mockReset().mockResolvedValue({ success: true });
});

describe('saving', () => {
  it('sends nothing until something changed and Save is pressed', () => {
    render(<RelationsEditor contentId="piece-1" relations={[LAB, CERT]} />);
    expect(saveButton()).toBeDisabled();
    remove('Example lab');
    expect(postJSON).not.toHaveBeenCalled();
    expect(saveButton()).toBeEnabled();
  });

  it('sends the references and nothing else, then asks the page to read the piece again', async () => {
    const onSaved = vi.fn();
    render(<RelationsEditor contentId="piece-1" relations={[LAB, CERT]} onSaved={onSaved} />);
    remove('Example lab');
    fireEvent.click(saveButton());
    await screen.findByText(SAVED_TEXT);
    expect(postJSON).toHaveBeenCalledWith('updateContentItem', {
      contentId: 'piece-1',
      updates: { relations: [{ source: 'certifications', id: 'example-cert' }] },
    });
    expect(onSaved).toHaveBeenCalledTimes(1);
    expect(saveButton()).toBeDisabled();
  });

  it('says a failed save failed, keeps the edit and leaves Save ready to press again', async () => {
    postJSON.mockRejectedValue(new Error(''));
    const onSaved = vi.fn();
    render(<RelationsEditor contentId="piece-1" relations={[LAB, CERT]} onSaved={onSaved} />);
    remove('Example lab');
    fireEvent.click(saveButton());
    expect(await screen.findByRole('alert')).toHaveTextContent(SAVE_FAILED);
    expect(onSaved).not.toHaveBeenCalled();
    expect(screen.queryByRole('link', { name: 'Example lab' })).toBeNull();
    await waitFor(() => expect(saveButton()).toBeEnabled());
  });

  it('says the list changed elsewhere, saves nothing more and reads the piece again', async () => {
    for (const status of [409, 412]) {
      postJSON.mockRejectedValue(Object.assign(new Error('example server sentence'), { status }));
      const onSaved = vi.fn();
      const { unmount } = render(
        <RelationsEditor contentId="piece-1" relations={[LAB, CERT]} onSaved={onSaved} />
      );
      remove('Example lab');
      fireEvent.click(saveButton());
      expect(await screen.findByRole('alert')).toHaveTextContent(CHANGED_ELSEWHERE);
      // The page is asked to read the piece again, and the edit is given up:
      // Save is off until a change is made on the list that comes back.
      expect(onSaved).toHaveBeenCalledTimes(1);
      await waitFor(() => expect(saveButton()).toBeDisabled());
      expect(postJSON).toHaveBeenCalledTimes(1);
      unmount();
      postJSON.mockClear();
    }
  });

  it('takes the list that is read again after such a refusal', async () => {
    postJSON.mockRejectedValue(Object.assign(new Error('changed'), { status: 409 }));
    const { rerender } = render(<RelationsEditor contentId="piece-1" relations={[LAB, CERT]} />);
    remove('Example lab');
    fireEvent.click(saveButton());
    await screen.findByRole('alert');
    // What the page reads back: someone else removed the certification.
    rerender(<RelationsEditor contentId="piece-1" relations={[LAB]} />);
    expect(screen.getByRole('link', { name: 'Example lab' })).toBeInTheDocument();
    expect(screen.queryByText('Example certification')).toBeNull();
  });

  it('shows the server’s own sentence when it sent one', async () => {
    postJSON.mockRejectedValue(new Error('A piece may name at most 20 related records.'));
    render(<RelationsEditor contentId="piece-1" relations={[LAB, CERT]} />);
    remove('Example lab');
    fireEvent.click(saveButton());
    expect(await screen.findByRole('alert')).toHaveTextContent('at most 20');
  });
});

describe('a new answer for the piece', () => {
  it('replaces the list on screen when nothing is unsaved', () => {
    const { rerender } = render(<RelationsEditor contentId="piece-1" relations={[LAB]} />);
    rerender(<RelationsEditor contentId="piece-1" relations={[CERT]} />);
    expect(screen.queryByRole('link', { name: 'Example lab' })).toBeNull();
    expect(screen.getByText('Example certification')).toBeInTheDocument();
  });

  it('does not replace an unsaved edit', () => {
    const { rerender } = render(<RelationsEditor contentId="piece-1" relations={[LAB, CERT]} />);
    remove('Example certification');
    rerender(
      <RelationsEditor contentId="piece-1" relations={[LAB, CERT, { source: 'labs', id: 'x' }]} />
    );
    expect(screen.queryByText('Example certification')).toBeNull();
    expect(saveButton()).toBeEnabled();
  });

  it('keeps the names it knew when an older server answers the list without them', () => {
    const { rerender } = render(<RelationsEditor contentId="piece-1" relations={[LAB]} />);
    // What a server from before this field answers: the stored references, bare.
    rerender(
      <RelationsEditor contentId="piece-1" relations={[{ source: 'labs', id: 'example-lab' }]} />
    );
    expect(screen.getByRole('link', { name: 'Example lab' })).toHaveAttribute('href', LAB.url);
    expect(screen.queryByText(new RegExp(NOT_NAMED))).toBeNull();
  });
});

describe('withKnownNames', () => {
  it('fills in only an entry the answer left unnamed, and never overrides what the server said', () => {
    const answered = [
      { source: 'labs', id: 'example-lab' },
      { source: 'certifications', id: 'example-cert', found: false },
      { source: 'content', id: 'unknown' },
    ];
    expect(withKnownNames(answered, [LAB, CERT])).toEqual([
      { source: 'labs', id: 'example-lab', title: 'Example lab', url: LAB.url, found: true },
      { source: 'certifications', id: 'example-cert', found: false },
      { source: 'content', id: 'unknown' },
    ]);
  });
});
