/**
 * A long title stays inside its box on Listen & Learn (#1951).
 *
 * Measured in a browser at 360, 390 and 1440 pixels wide and held here, as
 * far as a unit test can hold a layout:
 *
 *   - A book in the Library grid cuts its title to two lines and keeps the
 *     whole of it in `title`.
 *   - On the Review tab a book's button cuts a long title inside itself, with
 *     the whole of it in `title`. A button's text does not wrap, so a long
 *     title ran 298 pixels past a 360-pixel screen.
 */
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import BookCard from './BookCard';
import { SetPicker } from './shared';

vi.mock('@/lib/functionsBase', () => ({ resolveMediaUrl: (url) => url }));

const LONG =
  'Example title of about one hundred characters, written only to see where a long line is cut or wraps';

const nothing = () => {};

describe('a book in the Library grid', () => {
  it('keeps the whole of a title that is cut on hover', () => {
    render(
      <ul>
        <BookCard
          book={{ id: 'b1', kind: 'book', provider: 'azure', title: LONG }}
          onOpen={nothing}
        />
      </ul>
    );
    expect(screen.getByText(LONG)).toHaveAttribute('title', LONG);
  });
});

describe('the Review tab’s book buttons', () => {
  const books = [
    {
      id: 'azure_ex-100',
      kind: 'course',
      provider: 'azure',
      examCode: 'ex-100',
      title: 'A course',
    },
    { id: 'azure_long', kind: 'book', provider: 'azure', examCode: 'long', title: LONG },
  ];

  it('cut a long title inside the button and keep the whole of it in title', () => {
    render(<SetPicker sets={books} selected={null} onOpen={nothing} />);
    const button = screen.getByRole('button', { name: new RegExp(LONG) });
    expect(button).toHaveAttribute('title', LONG);
    expect(button).toHaveClass('max-w-full');
    // The title is the part that is cut; the provider beside it is not.
    expect(screen.getByText(LONG)).toHaveClass('truncate');
    // A course is named by its exam code, as before.
    expect(screen.getByRole('button', { name: /ex-100/ })).toHaveAttribute('title', 'ex-100');
  });
});
