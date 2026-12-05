/**
 * The full editor's preview and diff below 1024px wide (#2064, item 6).
 *
 * The Preview panel was `hidden lg:flex`: below 1024px it was not drawn at
 * all, so a phone or a narrow window had no preview and no diff, and Diff
 * mode still said "Diff view is shown in the Preview panel on the right".
 * Now the panel sits under the editor below 1024px and on the right from
 * there up, and the Diff-mode sentence names both places.
 *
 * jsdom applies no style sheet, so `displayAt` reads the panel's own
 * Tailwind classes the way the browser would at a given width: a class with
 * no prefix always applies, and `sm:`, `md:`, `lg:` or `xl:` applies from
 * that width up, the later one winning.
 */
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { EditorLayout } from './EditorLayout';
import { ContentTab } from './ContentTab';
import { useEditor } from '../context/EditorContext';

vi.mock('../context/EditorContext', () => ({ useEditor: vi.fn() }));
vi.mock('./SaveBar', () => ({ SaveBar: () => null }));
vi.mock('./ModulesTab', () => ({ ModulesTab: () => null }));
vi.mock('./MetadataTab', () => ({ MetadataTab: () => null }));
vi.mock('./BoardTab', () => ({ BoardTab: () => null }));
vi.mock('./PreviewPanel', () => ({ PreviewPanel: () => <p>The preview and the diff</p> }));

const BREAKPOINTS = { sm: 640, md: 768, lg: 1024, xl: 1280 };
const DISPLAYS = new Set(['hidden', 'flex', 'block', 'grid', 'inline']);
const DIRECTIONS = new Set(['flex-row', 'flex-col']);

/** The last class from `set` that applies at `width`, by Tailwind's rule. */
function lastAt(element, width, set) {
  let found = null;
  for (const token of element.className.split(/\s+/)) {
    const [prefix, name] = token.includes(':') ? token.split(':') : [null, token];
    if (!set.has(name)) continue;
    if (prefix === null || (BREAKPOINTS[prefix] && width >= BREAKPOINTS[prefix])) found = name;
  }
  return found;
}

const displayAt = (element, width) => lastAt(element, width, DISPLAYS);

function renderLayout(editorMode = 'sections') {
  useEditor.mockReturnValue({
    loading: false,
    loadError: '',
    activeTab: 'content',
    setActiveTab: vi.fn(),
    sections: [],
    selectedSection: null,
    selectedSectionIndex: -1,
    deletedSections: [],
    disabledSections: [],
    fields: { draft: '' },
    editorMode,
    setEditorMode: vi.fn(),
    setField: vi.fn(),
  });
  return render(<EditorLayout navigate={vi.fn()} />);
}

describe('the full editor’s Preview panel at every width', () => {
  it.each([360, 768, 1023])('is drawn under the editor at %ipx wide', async (width) => {
    renderLayout();
    expect(await screen.findByText('The preview and the diff')).toBeInTheDocument();
    const pane = screen.getByRole('region', { name: 'Preview' });
    expect(displayAt(pane, width)).toBe('flex');
    expect(lastAt(pane.parentElement, width, DIRECTIONS)).toBe('flex-col');
  });

  it.each([1024, 1440])('is drawn beside the editor, on the right, at %ipx wide', async (width) => {
    renderLayout();
    const pane = await screen.findByRole('region', { name: 'Preview' });
    expect(displayAt(pane, width)).toBe('flex');
    expect(lastAt(pane.parentElement, width, DIRECTIONS)).toBe('flex-row');
    expect(pane.parentElement.lastElementChild).toBe(pane);
  });
});

describe('Diff mode’s sentence', () => {
  it('names where the diff is at both widths, not only "on the right"', () => {
    useEditor.mockReturnValue({
      sections: [],
      selectedSection: null,
      selectedSectionIndex: -1,
      deletedSections: [],
      disabledSections: [],
      fields: { draft: '' },
      editorMode: 'diff',
      setEditorMode: vi.fn(),
      setField: vi.fn(),
    });
    render(<ContentTab />);
    expect(
      screen.getByText(
        'The diff is shown in the Preview panel: on the right on a wide screen, or below the editor on a narrower one.'
      )
    ).toBeInTheDocument();
    expect(screen.queryByText(/Preview panel on the right\.$/)).toBeNull();
  });
});
