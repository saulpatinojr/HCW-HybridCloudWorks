/**
 * Study sparks (#2436, T3b): add and remove one at a time, the 280-character
 * limit, and the box says long writing goes to the Second Brain.
 */
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import StudySparks from './StudySparks';

const SPARKS = [
  { id: 's_1', day: '2026-02-01', text: 'Older example spark', minutes: 20 },
  { id: 's_2', day: '2026-02-10', text: 'Newer example spark', minutes: null },
];

describe('StudySparks', () => {
  it('lists the newest spark first', () => {
    render(<StudySparks sparks={SPARKS} onAdd={vi.fn()} onRemove={vi.fn()} busy={false} />);
    const items = screen.getAllByRole('listitem');
    expect(items[0]).toHaveTextContent('Newer example spark');
    expect(items[1]).toHaveTextContent('20 min');
  });

  it('adds one spark and empties the box once it is saved', async () => {
    const onAdd = vi.fn().mockResolvedValue({ ok: true });
    render(<StudySparks sparks={[]} onAdd={onAdd} onRemove={vi.fn()} busy={false} />);
    const box = screen.getByLabelText('Add a spark');
    fireEvent.change(box, { target: { value: '  Example idea  ' } });
    fireEvent.change(screen.getByLabelText('Minutes'), { target: { value: '25' } });
    fireEvent.click(screen.getByRole('button', { name: /Add spark/ }));
    await waitFor(() => expect(onAdd).toHaveBeenCalledWith({ text: 'Example idea', minutes: 25 }));
    await waitFor(() => expect(box).toHaveValue(''));
  });

  it('keeps the text when the server refuses it', async () => {
    const onAdd = vi.fn().mockResolvedValue(null);
    render(<StudySparks sparks={[]} onAdd={onAdd} onRemove={vi.fn()} busy={false} />);
    const box = screen.getByLabelText('Add a spark');
    fireEvent.change(box, { target: { value: 'Example idea' } });
    fireEvent.click(screen.getByRole('button', { name: /Add spark/ }));
    await waitFor(() => expect(onAdd).toHaveBeenCalled());
    expect(box).toHaveValue('Example idea');
  });

  it('removes one spark by its id', () => {
    const onRemove = vi.fn();
    render(<StudySparks sparks={SPARKS} onAdd={vi.fn()} onRemove={onRemove} busy={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'Remove the spark of 2026-02-01' }));
    expect(onRemove).toHaveBeenCalledWith('s_1');
  });

  it('holds the box to 280 characters and says how many are left', () => {
    render(<StudySparks sparks={[]} onAdd={vi.fn()} onRemove={vi.fn()} busy={false} />);
    const box = screen.getByLabelText('Add a spark');
    expect(box).toHaveAttribute('maxLength', '280');
    fireEvent.change(box, { target: { value: 'x'.repeat(30) } });
    expect(screen.getByText('250 of 280 characters left')).toBeInTheDocument();
  });

  it('offers to write a spark up in the Second Brain, or opens the note it was written up in', () => {
    const record = { id: 'cert_tracker_1', name: 'Example Cloud Associate', examCode: 'EX-100' };
    const sparks = [SPARKS[0], { ...SPARKS[1], brainNoteRef: 'note-1' }];
    render(
      <MemoryRouter>
        <StudySparks
          record={record}
          sparks={sparks}
          onAdd={vi.fn()}
          onRemove={vi.fn()}
          busy={false}
        />
      </MemoryRouter>
    );
    expect(screen.getByRole('link', { name: 'Write it up: spark of 2026-02-01' })).toHaveAttribute(
      'href',
      '/admin/second-brain?capture=new'
    );
    expect(
      screen.getByRole('link', { name: 'Open its note: spark of 2026-02-10' })
    ).toHaveAttribute('href', '/admin/second-brain?item=note-1');
    expect(screen.getByRole('link', { name: /Start a note in the Second Brain/ })).toBeVisible();
  });

  it('says longer writing goes in the Second Brain', () => {
    render(<StudySparks sparks={[]} onAdd={vi.fn()} onRemove={vi.fn()} busy={false} />);
    expect(screen.getByText(/Longer writing goes in/)).toHaveTextContent('Second Brain');
  });

  it('cannot add while busy or empty', () => {
    const { rerender } = render(
      <StudySparks sparks={[]} onAdd={vi.fn()} onRemove={vi.fn()} busy={false} />
    );
    expect(screen.getByRole('button', { name: /Add spark/ })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Add a spark'), { target: { value: 'Example' } });
    rerender(<StudySparks sparks={[]} onAdd={vi.fn()} onRemove={vi.fn()} busy />);
    expect(screen.getByRole('button', { name: /Add spark/ })).toBeDisabled();
  });
});
