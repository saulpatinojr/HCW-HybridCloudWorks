import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { toneClasses } from '@/lib/status';
import EditorDiffView from './EditorDiffView';

const lines = (container, status) => [
  ...container.querySelectorAll(`[data-line-status="${status}"]`),
];

describe('EditorDiffView', () => {
  it('says there is nothing to show when the two texts match', () => {
    render(<EditorDiffView baseText="same" editedText="same" />);
    expect(screen.getByText('No differences detected yet.')).toBeInTheDocument();
  });

  it('marks a changed and a removed line with a sign and words, not colour alone', () => {
    const base = ['one', 'two', 'three'].join('\n');
    const edited = ['one', 'TWO'].join('\n');
    const { container } = render(<EditorDiffView baseText={base} editedText={edited} />);

    // Each line is drawn twice: once in each column.
    expect(lines(container, 'same')).toHaveLength(2);
    expect(lines(container, 'changed')).toHaveLength(2);
    expect(lines(container, 'removed')).toHaveLength(2);

    const [changed] = lines(container, 'changed');
    expect(changed).toHaveClass(toneClasses('warn').bg, toneClasses('warn').border);
    expect(changed).toHaveTextContent('~');
    expect(changed).toHaveTextContent('Changed');

    const [removed] = lines(container, 'removed');
    expect(removed).toHaveClass(toneClasses('bad').bg, toneClasses('bad').border);
    expect(removed).toHaveTextContent('Removed');

    // An unchanged line has no sign and no words.
    expect(lines(container, 'same')[0]).not.toHaveTextContent(/Changed|Added|Removed/);
  });

  it('marks a line that only the edited text has as added', () => {
    const edited = ['one', 'new'].join('\n');
    const { container } = render(<EditorDiffView baseText="one" editedText={edited} />);
    const [added] = lines(container, 'added');
    expect(added).toHaveClass(toneClasses('ok').bg, toneClasses('ok').border);
    expect(added).toHaveTextContent('+');
    expect(added).toHaveTextContent('Added');
  });
});
