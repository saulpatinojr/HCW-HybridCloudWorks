/**
 * RecordSourceSwitch, the pull-down that chooses which Page's records a
 * picker shows (#1951). What must hold: it lists the sources it is given by
 * their own labels, in the order given; it hands back the id chosen; a name
 * that is not a record source is left out; and with fewer than two sources
 * it draws nothing, because there is nothing to choose.
 */
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';

import RecordSourceSwitch, { knownSources } from './RecordSourceSwitch';
import { RECORD_SOURCES } from '@/lib/recordSources';

const ALL = RECORD_SOURCES.map((source) => source.id);

describe('RecordSourceSwitch', () => {
  it('lists each source by its own label, in the order given, under the label "From"', () => {
    render(<RecordSourceSwitch sources={ALL} value={ALL[0]} onChange={() => {}} />);
    const from = screen.getByRole('combobox', { name: 'From' });
    expect(
      within(from)
        .getAllByRole('option')
        .map((option) => option.textContent)
    ).toEqual(RECORD_SOURCES.map((source) => source.label));
    expect(from).toHaveValue(ALL[0]);
  });

  it('hands back the id of the source chosen', () => {
    const onChange = vi.fn();
    render(<RecordSourceSwitch sources={ALL} value={ALL[0]} onChange={onChange} />);
    fireEvent.change(screen.getByRole('combobox', { name: 'From' }), {
      target: { value: 'content' },
    });
    expect(onChange).toHaveBeenCalledWith('content');
  });

  it('takes another label', () => {
    render(<RecordSourceSwitch sources={ALL} value={ALL[0]} onChange={() => {}} label="Page" />);
    expect(screen.getByRole('combobox', { name: 'Page' })).toBeInTheDocument();
  });

  it('leaves out a name that is not a record source', () => {
    render(
      <RecordSourceSwitch
        sources={['speaking', 'no-such-source', 'content']}
        value="speaking"
        onChange={() => {}}
      />
    );
    expect(screen.getAllByRole('option').map((option) => option.value)).toEqual([
      'speaking',
      'content',
    ]);
  });

  it('draws nothing when there are fewer than two sources to choose among', () => {
    const { container, rerender } = render(
      <RecordSourceSwitch sources={['content']} value="content" onChange={() => {}} />
    );
    expect(container).toBeEmptyDOMElement();
    rerender(
      <RecordSourceSwitch
        sources={['content', 'no-such-source']}
        value="content"
        onChange={() => {}}
      />
    );
    expect(container).toBeEmptyDOMElement();
    rerender(<RecordSourceSwitch sources={undefined} value="" onChange={() => {}} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('puts its label above the pull-down, as the filters of the picker do', () => {
    render(<RecordSourceSwitch sources={ALL} value={ALL[0]} onChange={() => {}} />);
    const from = screen.getByRole('combobox', { name: 'From' });
    expect(from).toHaveClass('block');
    expect(from.previousElementSibling).toHaveTextContent('From');
  });
});

describe('knownSources', () => {
  it('answers the entries of the list for the ids it knows', () => {
    expect(knownSources(['content', 'speaking'])).toEqual([
      RECORD_SOURCES.find((source) => source.id === 'content'),
      RECORD_SOURCES.find((source) => source.id === 'speaking'),
    ]);
    expect(knownSources(['no-such-source'])).toEqual([]);
    expect(knownSources(null)).toEqual([]);
  });
});
