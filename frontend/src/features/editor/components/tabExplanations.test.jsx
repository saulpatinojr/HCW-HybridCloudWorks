/**
 * The full editor's tabs keep their explanations behind a question mark
 * (#1951). Each tab had a grey line of how-to text beside or under its label:
 * "Drag to reorder. Modules can move between sections." on Board, a line that
 * changed with the filter on Modules, "(click to restore)" inside a label on
 * Content. The admin design system puts such a line one press away, in the
 * info card beside the label.
 *
 * Every test here opens the question mark before it looks for the words: a
 * test that only says the words are absent from the page would pass with the
 * explanation deleted outright.
 */
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { BoardTab } from './BoardTab';
import { ContentTab } from './ContentTab';
import { ModulesTab } from './ModulesTab';
import { useEditor } from '../context/EditorContext';
import { MAX_MODULES } from '@/lib/moduleParser';

vi.mock('../context/EditorContext', () => ({ useEditor: vi.fn() }));
// The form under the Modules list has its own state and inputs; this file is
// about the list's heading.
vi.mock('./ModuleForm', () => ({ ModuleForm: () => <div>Module form</div> }));

/** Two made-up sections, the first holding one made-up module. */
const sections = [
  { title: 'Opening', level: 1, content: '# Opening\nMade-up words.\n<!-- MODULE_0 -->' },
  { title: 'Second part', level: 2, content: '## Second part\nMore made-up words.' },
];
const moduleItems = [{ type: 'fact', align: 'left', content: 'A made-up fact.' }];

/** The editor state the three tabs read, with nothing selected to edit. */
const editorState = (over = {}) => ({
  sections,
  moduleItems,
  sectionModuleOffsets: [0, 1],
  selectedSection: sections[0],
  selectedSectionIndex: 0,
  sectionFrameStates: [],
  disabledSections: [],
  deletedSections: [],
  editingModuleIndex: -1,
  fields: { draft: sections.map((section) => section.content).join('\n\n') },
  editorMode: 'sections',
  ...Object.fromEntries(
    [
      'handleSectionSelect',
      'reorderSections',
      'updateSelectedSection',
      'moveSelectedSection',
      'addSectionAfterSelected',
      'removeSelectedSection',
      'restoreDeletedSection',
      'disableSectionAtIndex',
      'enableDisabledSection',
      'toggleSelectedSectionTextFrame',
      'toggleSelectedSectionFrameAlign',
      'setField',
      'setEditorMode',
      'reorderBoardItems',
      'reorderModules',
      'editModule',
      'deleteModule',
      'setModuleAlignAtIndex',
      'setActiveTab',
    ].map((name) => [name, vi.fn()])
  ),
  ...over,
});

/** Press the question mark with this name and hand back the card it opens. */
function openInfo(name) {
  fireEvent.click(screen.getByRole('button', { name }));
  return screen.getByRole('group', { name });
}

describe('the full editor keeps its explanations behind a question mark', () => {
  it('Board: the heading keeps its counts, and how to work the board is one press away', () => {
    useEditor.mockReturnValue(editorState());
    render(<BoardTab />);

    expect(screen.getByRole('heading', { name: 'Board — 2 sections, 1 module' })).toBeTruthy();
    const says = /A module can be moved into another section/;
    expect(screen.queryByText(says)).toBeNull();
    expect(openInfo('About Board').textContent).toMatch(says);
  });

  it('Modules: the list says which section it shows, and the rest is one press away', () => {
    useEditor.mockReturnValue(editorState());
    render(<ModulesTab />);

    expect(screen.getByRole('heading', { name: 'Modules in "Opening" — 1' })).toBeTruthy();
    const says = /Show all lists every module in the article/;
    expect(screen.queryByText(says)).toBeNull();
    const card = openInfo('About this list');
    expect(card.textContent).toMatch(says);
    expect(card.textContent).toMatch(/Drag a module to move it/);
  });

  it('Modules: the same question mark is there when every module is listed', () => {
    useEditor.mockReturnValue(editorState());
    render(<ModulesTab />);

    fireEvent.click(screen.getByRole('button', { name: 'Show all' }));
    // The count is out of the real limit, the one the form beside it shows.
    // It read "/10" while the limit was 14.
    expect(screen.getByRole('heading', { name: `All modules — 1/${MAX_MODULES}` })).toBeTruthy();
    expect(openInfo('About this list').textContent).toMatch(/Drag a module to move it/);
  });

  it('Content: a hidden section is put back by pressing it, and the heading says so one press away', () => {
    const state = editorState({ disabledSections: [{ title: 'Left out for now' }] });
    useEditor.mockReturnValue(state);
    render(<ContentTab />);

    // Three words at most: the instruction is no longer part of the heading.
    expect(screen.getByRole('heading', { name: 'Hidden sections' })).toBeTruthy();
    const says = /Press one to put it back/;
    expect(screen.queryByText(says)).toBeNull();
    expect(openInfo('About Hidden sections').textContent).toMatch(says);

    fireEvent.click(screen.getByRole('button', { name: 'Left out for now' }));
    expect(state.enableDisabledSection).toHaveBeenCalledWith(0);
  });

  it('Content: no heading and no question mark while nothing is hidden', () => {
    useEditor.mockReturnValue(editorState());
    render(<ContentTab />);

    expect(screen.queryByRole('heading', { name: 'Hidden sections' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'About Hidden sections' })).toBeNull();
  });
});
