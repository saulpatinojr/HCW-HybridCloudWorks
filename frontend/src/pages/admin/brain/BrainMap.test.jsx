import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import { useReducedMotion } from 'framer-motion';
import BrainMap from './BrainMap';
vi.mock('framer-motion', () => ({ useReducedMotion: vi.fn() }));
const nodes = [
  { id: 'a', title: 'Docker release', type: 'note', tags: ['docker'] },
  { id: 'b', title: 'Pipeline research', type: 'reference', tags: ['docker'] },
  { id: 'c', title: 'Unrelated Azure', type: 'reference', tags: [] },
];
const edges = [{ from: 'a', to: 'b', kind: 'explicit' }];
beforeEach(() => {
  localStorage.clear();
  document.documentElement.classList.remove('dark');
  useReducedMotion.mockReturnValue(true);
});
describe('interactive map', () => {
  it('opens a full-screen dialog, closes with X or Escape and returns focus', async () => {
    render(<BrainMap nodes={nodes} edges={edges} onSelect={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Full screen' }));
    const dialog = await screen.findByRole('dialog', { name: 'Knowledge map' });
    expect(within(dialog).getByRole('region', { name: 'Knowledge canvas' })).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close', exact: true }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() => expect(screen.getByRole('button', { name: 'Full screen' })).toHaveFocus());
    fireEvent.click(screen.getByRole('button', { name: 'Full screen' }));
    await screen.findByRole('dialog');
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });
  it('restores the palette and label size after remounting without storing note text', async () => {
    const first = render(<BrainMap nodes={nodes} edges={edges} onSelect={vi.fn()} />);
    fireEvent.click(screen.getByText('Appearance', { exact: true }));
    fireEvent.click(screen.getByRole('button', { name: 'Warm', exact: true }));
    fireEvent.change(screen.getByLabelText('Map label size'), { target: { value: '10' } });
    fireEvent.change(screen.getByLabelText('Note color'), { target: { value: '#075985' } });
    first.unmount();
    render(<BrainMap nodes={nodes} edges={edges} onSelect={vi.fn()} />);
    await screen.findByRole('button', { name: 'Explore Docker release' });
    expect(screen.getByRole('button', { name: 'Warm', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    expect(screen.getByLabelText('Map label size')).toHaveValue('10');
    expect(screen.getByLabelText('Note color')).toHaveValue('#075985');
    expect(localStorage.getItem('hcw.brain.map.appearance.v1')).not.toContain('Docker release');
    fireEvent.click(screen.getByRole('button', { name: 'Reset appearance' }));
    expect(screen.getByRole('button', { name: 'Automatic', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
  });
  it('with no scheme chosen, draws Night in the dark theme and Cloud in the light one, and follows a switch (#1987)', async () => {
    render(<BrainMap nodes={nodes} edges={edges} onSelect={vi.fn()} />);
    const canvas = screen.getByTestId('map-canvas');
    expect(canvas).toHaveAttribute('data-palette', 'cloud');
    document.documentElement.classList.add('dark');
    await waitFor(() => expect(canvas).toHaveAttribute('data-palette', 'night'));
    document.documentElement.classList.remove('dark');
    await waitFor(() => expect(canvas).toHaveAttribute('data-palette', 'cloud'));
    fireEvent.click(screen.getByText('Appearance', { exact: true }));
    expect(screen.getByRole('button', { name: 'Automatic', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    expect(localStorage.getItem('hcw.brain.map.appearance.v1')).toBeNull();
  });
  it('keeps a scheme the owner chose in both themes (#1987)', async () => {
    document.documentElement.classList.add('dark');
    const first = render(<BrainMap nodes={nodes} edges={edges} onSelect={vi.fn()} />);
    expect(screen.getByTestId('map-canvas')).toHaveAttribute('data-palette', 'night');
    fireEvent.click(screen.getByText('Appearance', { exact: true }));
    fireEvent.click(screen.getByRole('button', { name: 'Paper', exact: true }));
    expect(screen.getByTestId('map-canvas')).toHaveAttribute('data-palette', 'paper');
    document.documentElement.classList.remove('dark');
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Automatic', exact: true })).toBeInTheDocument()
    );
    expect(screen.getByTestId('map-canvas')).toHaveAttribute('data-palette', 'paper');
    first.unmount();
    render(<BrainMap nodes={nodes} edges={edges} onSelect={vi.fn()} />);
    expect(screen.getByTestId('map-canvas')).toHaveAttribute('data-palette', 'paper');
    document.documentElement.classList.add('dark');
    await new Promise((done) => setTimeout(done, 0));
    expect(screen.getByTestId('map-canvas')).toHaveAttribute('data-palette', 'paper');
  });
  it('explores a node with the keyboard, isolates its neighborhood and opens its real item', async () => {
    const open = vi.fn();
    render(<BrainMap nodes={nodes} edges={edges} onSelect={open} />);
    const graph = screen.getByRole('group', { name: 'Interactive knowledge graph' });
    fireEvent.keyDown(
      await within(graph).findByRole('button', { name: 'Explore Docker release' }),
      { key: 'Enter' }
    );
    expect(screen.getByRole('heading', { name: 'Docker release' })).toBeInTheDocument();
    expect(screen.getByText('Connections · 1')).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Selected neighborhood'));
    expect(
      within(graph).queryByRole('button', { name: 'Explore Unrelated Azure' })
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Open note', exact: true }));
    expect(open).toHaveBeenCalledWith('a');
    fireEvent.click(screen.getByRole('button', { name: 'Clear selected node' }));
    expect(screen.getByRole('heading', { name: 'Follow an idea' })).toBeInTheDocument();
    expect(
      await within(graph).findByRole('button', { name: 'Explore Unrelated Azure' })
    ).toBeInTheDocument();
  });
  it('shows an honest empty filter state and honors reduced motion', async () => {
    useReducedMotion.mockReturnValue(true);
    render(<BrainMap nodes={nodes} edges={edges} onSelect={vi.fn()} />);
    fireEvent.change(screen.getByLabelText('Find in map'), { target: { value: 'missing topic' } });
    expect(await screen.findByText(/No items match these filters/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Find in map'), { target: { value: '' } });
    expect(
      await screen.findByRole('button', { name: 'Explore Docker release' })
    ).toBeInTheDocument();
  });
});

function graph0() {
  return screen.getByRole('group', { name: 'Interactive knowledge graph' });
}

describe('the recency view (#2292)', () => {
  const dated = [
    {
      id: 'note-old-1',
      title: 'Old note',
      type: 'note',
      tags: [],
      updatedAt: '2026-01-05T00:00:00Z',
    },
    {
      id: 'note-new-1',
      title: 'Fresh note',
      type: 'note',
      tags: [],
      updatedAt: '2026-09-16T00:00:00Z',
    },
    { id: 'note-plain-1', title: 'Undated note', type: 'note', tags: [] },
  ];
  const datedEdges = [{ from: 'note-old-1', to: 'note-new-1', kind: 'explicit' }];
  // The fill of the node's painted circle (the first circle is the
  // transparent hit area; a focused node grows a halo before it).
  const fillOf = (name) => {
    const node = within(graph0()).getByRole('button', { name });
    return [...node.querySelectorAll('circle')]
      .map((circle) => circle.getAttribute('fill'))
      .find((fill) => fill && fill !== 'transparent');
  };

  it('paints the type colours until Recency is chosen, then the scale, with undated items neutral', async () => {
    render(<BrainMap nodes={dated} edges={datedEdges} onSelect={vi.fn()} />);
    await screen.findByRole('button', { name: 'Explore Old note' });
    fireEvent.click(screen.getByRole('button', { name: 'Type' }));
    expect(fillOf('Explore Old note')).toBe('#0369a1');
    expect(screen.queryByText('Last updated')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Recency' }));
    expect(fillOf('Explore Old note')).toBe('#2563eb');
    expect(fillOf('Explore Fresh note')).toBe('#ea580c');
    expect(fillOf('Explore Undated note')).toBe('#94a3b8');
    expect(
      screen.getByRole('img', { name: 'Recency scale, oldest 2026-01-05 to newest 2026-09-16' })
    ).toBeInTheDocument();
    expect(screen.getByText('undated')).toBeInTheDocument();
    expect(screen.getByText('Last updated')).toBeInTheDocument();
  });

  it('keeps the chosen mode across a remount, like the rest of the appearance', async () => {
    const first = render(<BrainMap nodes={dated} edges={datedEdges} onSelect={vi.fn()} />);
    await screen.findByRole('button', { name: 'Explore Old note' });
    fireEvent.click(screen.getByRole('button', { name: 'Recency' }));
    first.unmount();
    render(<BrainMap nodes={dated} edges={datedEdges} onSelect={vi.fn()} />);
    await screen.findByRole('button', { name: 'Explore Old note' });
    expect(screen.getByRole('button', { name: 'Recency' })).toHaveAttribute('aria-pressed', 'true');
    expect(fillOf('Explore Old note')).toBe('#2563eb');
    fireEvent.click(screen.getByRole('button', { name: 'Type' }));
    expect(fillOf('Explore Old note')).toBe('#0369a1');
  });

  const factOf = (name) =>
    screen
      .getAllByRole('term')
      .find((term) => term.textContent === name)
      .nextElementSibling.textContent.trim();
  it('shows the fact card: link count, updated stamp and the item id', async () => {
    render(<BrainMap nodes={dated} edges={datedEdges} onSelect={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Explore Old note' }));
    expect(screen.getByRole('heading', { name: 'Old note' })).toBeInTheDocument();
    expect(factOf('Links')).toBe('1');
    expect(factOf('Updated')).toBe('2026-01-05 00:00');
    expect(screen.getByText('note-old-1')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Explore Undated note' }));
    expect(factOf('Updated')).toBe('no trusted date');
    expect(factOf('Links')).toBe('0');
  });
});

describe('the workbench', () => {
  const transformOf = (name) =>
    within(graph0()).getByRole('button', { name }).getAttribute('transform');

  it('colours by subject at first, names each subject and says what a link is', async () => {
    render(<BrainMap nodes={nodes} edges={edges} onSelect={vi.fn()} />);
    const button = screen.getByRole('button', { name: 'Subject' });
    expect(button).toHaveAttribute('aria-pressed', 'true');
    const subjects = screen.getByRole('list', { name: 'Subjects on the map' });
    expect(within(subjects).getByRole('button', { name: /docker/ })).toHaveTextContent('2');
    fireEvent.click(await screen.findByRole('button', { name: 'Explore Docker release' }));
    expect(screen.getByText('Explicit link, links to')).toBeInTheDocument();
  });
  it('leaves every node where it is when a filter changes', () => {
    render(<BrainMap nodes={nodes} edges={edges} onSelect={vi.fn()} />);
    const before = transformOf('Explore Docker release');
    expect(before).toMatch(/^translate\(-?[\d.]+,-?[\d.]+\)$/);
    fireEvent.click(screen.getByLabelText('Hide unconnected'));
    fireEvent.click(screen.getByLabelText('Suggested links'));
    fireEvent.change(screen.getByLabelText('Find in map'), { target: { value: 'docker' } });
    expect(transformOf('Explore Docker release')).toBe(before);
  });
  it('keeps nodes and colours in place when the page shows one type, and drops a hidden selection', async () => {
    const props = { nodes, edges, onSelect: vi.fn() };
    const { rerender } = render(<BrainMap {...props} />);
    const before = transformOf('Explore Pipeline research');
    fireEvent.click(screen.getByRole('button', { name: 'Explore Docker release' }));
    rerender(<BrainMap {...props} type="reference" />);
    expect(transformOf('Explore Pipeline research')).toBe(before);
    expect(
      within(graph0()).queryByRole('button', { name: 'Explore Docker release' })
    ).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Follow an idea' })).toBeInTheDocument();
    rerender(<BrainMap {...props} />);
    expect(transformOf('Explore Pipeline research')).toBe(before);
  });
  it('shows a subject by its exact tag, without look-alikes or linked items', () => {
    const list = [
      { id: '1', title: 'Agents', type: 'note', tags: ['ai'] },
      { id: '2', title: 'Models', type: 'note', tags: ['ai'] },
      { id: '3', title: 'Email setup', type: 'note', tags: ['mail'] },
    ];
    const links = [{ from: '1', to: '3', kind: 'explicit' }];
    render(<BrainMap nodes={list} edges={links} onSelect={vi.fn()} />);
    const subjects = screen.getByRole('list', { name: 'Subjects on the map' });
    fireEvent.click(within(subjects).getByRole('button', { name: /ai/ }));
    expect(within(graph0()).getAllByRole('button')).toHaveLength(2);
  });
  it('lists the most connected item first; a row selects it and its arrow opens it', () => {
    const open = vi.fn();
    render(<BrainMap nodes={nodes} edges={edges} onSelect={open} />);
    const table = screen.getByRole('table', { name: 'Map items' });
    expect(within(table).getAllByRole('row').at(-1)).toHaveTextContent('Unrelated Azure');
    fireEvent.click(within(table).getByRole('button', { name: 'Show Docker release on the map' }));
    expect(screen.getByRole('heading', { name: 'Docker release' })).toBeInTheDocument();
    expect(open).not.toHaveBeenCalled();
    fireEvent.click(within(table).getByRole('button', { name: 'Open Docker release' }));
    expect(open).toHaveBeenCalledWith('a');
  });
});
