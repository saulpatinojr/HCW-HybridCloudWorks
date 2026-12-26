/**
 * The AI buttons beside Title and Subtitle, and the carets that show the body
 * or the preview alone. Made-up drafts only.
 */
import React, { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

const postJSON = vi.fn();
vi.mock('@/lib/api', () => ({ getJSON: vi.fn(async () => ({ value: null })), postJSON }));

const { default: DraftEditor } = await import('./DraftEditor');
const { EMPTY_FORM } = await import('./draftForm');
const { suggestFailure } = await import('./useLineSuggestions');

const noop = () => {};
const FORM = { ...EMPTY_FORM, title: 'My title', subtitle: 'My subtitle', body: 'Example text.' };
const open = { edit: true, save: true };

function Page({ id = 'd1', actions = open }) {
  const [form, setForm] = useState(FORM);
  return (
    <MemoryRouter>
      <DraftEditor
        draft={{ id, stage: 'draft', actions }}
        form={form}
        onChange={(key, value) => setForm((prev) => ({ ...prev, [key]: value }))}
        saveState={{}}
        dirty={false}
        busy={null}
        onSave={noop}
        onSendToReview={noop}
        onDelete={noop}
        onBackToDrafts={noop}
      />
    </MemoryRouter>
  );
}

const titleBox = () => screen.getByLabelText('Title');
const press = (name) => fireEvent.click(screen.getByRole('button', { name }));
const askTitle = () => press('AI: suggest a new title');
const list = () => screen.findByRole('group', { name: 'Suggestions for the title' });

beforeEach(() => {
  postJSON.mockReset();
  window.localStorage.clear();
});

describe('the AI button beside Title and Subtitle', () => {
  it('sends the text on screen, changes nothing until a pick, and can go back', async () => {
    postJSON.mockResolvedValue({ options: ['One', 'Two', 'Three'] });
    render(<Page />);
    askTitle();
    const group = await list();
    expect(postJSON).toHaveBeenCalledWith('cms/drafts/suggest', {
      field: 'title',
      title: 'My title',
      subtitle: 'My subtitle',
      body: 'Example text.',
      avoid: [],
    });
    expect(titleBox()).toHaveValue('My title');
    fireEvent.click(within(group).getByRole('button', { name: 'Two' }));
    expect(titleBox()).toHaveValue('Two');
    expect(within(group).getByRole('button', { name: 'Two' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    fireEvent.click(within(group).getByRole('button', { name: /My title/ }));
    expect(titleBox()).toHaveValue('My title');
    press('Done');
    expect(screen.getByRole('button', { name: 'AI: suggest a new title' })).toHaveFocus();
    expect(screen.queryByRole('group', { name: /Suggestions/ })).toBeNull();
  });

  it('fills the subtitle from its own button', async () => {
    postJSON.mockResolvedValue({ options: ['Short and dry'] });
    render(<Page />);
    press('AI: suggest a new subtitle');
    fireEvent.click(await screen.findByRole('button', { name: 'Short and dry' }));
    expect(postJSON.mock.calls[0][1].field).toBe('subtitle');
    expect(screen.getByLabelText('Subtitle')).toHaveValue('Short and dry');
    expect(titleBox()).toHaveValue('My title');
  });

  it('asks for different lines on Try again, and keeps the picked one and the first one', async () => {
    postJSON.mockResolvedValueOnce({ options: ['One', 'Two'] });
    postJSON.mockResolvedValueOnce({ options: ['Three'] });
    render(<Page />);
    askTitle();
    fireEvent.click(within(await list()).getByRole('button', { name: 'Two' }));
    press('Try again');
    await screen.findByRole('button', { name: 'Three' });
    expect(postJSON.mock.calls[1][1].avoid).toEqual(['One', 'Two', 'My title']);
    const names = within(await list())
      .getAllByRole('listitem')
      .map((item) => item.textContent);
    expect(names).toEqual(['My title (yours)', 'Two', 'Three']);
  });

  it('puts the lines away when the owner types another one', async () => {
    postJSON.mockResolvedValue({ options: ['One'] });
    render(<Page />);
    askTitle();
    await list();
    fireEvent.change(titleBox(), { target: { value: 'Typed' } });
    expect(screen.queryByRole('group', { name: /Suggestions/ })).toBeNull();
  });

  it('asks once while it works, and keeps the answer through the first save', async () => {
    let answer;
    postJSON.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const { rerender } = render(<Page id={null} />);
    askTitle();
    askTitle();
    expect(postJSON).toHaveBeenCalledTimes(1);
    rerender(<Page id="d1" />);
    await act(async () => answer({ options: ['One'] }));
    expect(await list()).toBeInTheDocument();
  });

  it('stays closed when Done is pressed during Try again', async () => {
    let answer;
    postJSON.mockResolvedValueOnce({ options: ['One'] });
    postJSON.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    render(<Page />);
    askTitle();
    await list();
    press('Try again');
    press('Done');
    await act(async () => answer({ options: ['Two'] }));
    expect(screen.queryByRole('group', { name: /Suggestions/ })).toBeNull();
  });

  it('says so and leaves the box alone when the server has no such route yet', async () => {
    postJSON.mockRejectedValue(Object.assign(new Error('failed'), { status: 404 }));
    render(<Page />);
    askTitle();
    expect(await screen.findByRole('alert')).toHaveTextContent('next server deploy');
    expect(titleBox()).toHaveValue('My title');
  });

  it('words each other failure', () => {
    expect(suggestFailure({ status: 409, code: 'X', message: 'Switched off.' })).toBe(
      'Switched off.'
    );
    expect(suggestFailure(new Error('cms/drafts/suggest timed out after 55s'))).toMatch(/too long/);
    expect(suggestFailure({ status: 500, message: 'internal words' })).not.toMatch(/internal/);
  });

  it('is not there on a draft that cannot be edited', () => {
    render(<Page actions={{}} />);
    expect(screen.queryByRole('button', { name: /^AI:/ })).toBeNull();
  });
});

describe('the carets on the body and the preview', () => {
  const body = () => screen.getByLabelText('Body (markdown)').parentElement;
  const preview = () => document.querySelector('section[aria-label="Preview"]');
  const shown = () => [body(), preview()].map((column) => !column.classList.contains('hidden'));

  it('shows one alone, then both again', () => {
    render(<Page />);
    expect(shown()).toEqual([true, true]);
    press('Show only the body');
    expect(shown()).toEqual([true, false]);
    fireEvent.click(within(body()).getByRole('button', { name: 'Show the body and the preview' }));
    press('Show only the preview');
    expect(shown()).toEqual([false, true]);
  });

  it('remembers the choice for the next draft', () => {
    const { unmount } = render(<Page />);
    press('Show only the preview');
    unmount();
    render(<Page id="d2" />);
    expect(shown()).toEqual([false, true]);
  });
});
