/**
 * The pencil and bin buttons on the full editor's Board and Modules tabs show
 * only an icon, so each carries a name in words (#2064). Without one a screen
 * reader read every one of them as "button", with nothing to tell the pencil
 * from the bin or one module from the next.
 */
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { BoardTab } from './BoardTab';
import { ModulesTab } from './ModulesTab';
import { useEditor } from '../context/EditorContext';

vi.mock('../context/EditorContext', () => ({ useEditor: vi.fn() }));
// The form under the Modules list has its own state and inputs; this file is
// about the list's buttons.
vi.mock('./ModuleForm', () => ({ ModuleForm: () => <div>Module form</div> }));

/** One made-up section holding one made-up module of a two-word type. */
const sections = [
  { title: 'Opening', level: 1, content: '# Opening\nMade-up words.\n<!-- MODULE_0 -->' },
];
const moduleItems = [{ type: 'pull_quote', align: 'left', content: 'A made-up quote.' }];

/** The editor state the two tabs read, with nothing selected to edit. */
const editorState = () => ({
  sections,
  moduleItems,
  sectionModuleOffsets: [0],
  selectedSection: sections[0],
  selectedSectionIndex: 0,
  editingModuleIndex: -1,
  ...Object.fromEntries(
    [
      'reorderBoardItems',
      'reorderModules',
      'editModule',
      'deleteModule',
      'setModuleAlignAtIndex',
      'handleSectionSelect',
      'setActiveTab',
    ].map((name) => [name, vi.fn()])
  ),
});

describe('the editor’s icon buttons say what they do', () => {
  it('Board: the section’s pencil and the module’s pencil and bin each have a name', () => {
    const state = editorState();
    useEditor.mockReturnValue(state);
    render(<BoardTab />);

    fireEvent.click(screen.getByRole('button', { name: 'Edit section: Opening' }));
    expect(state.handleSectionSelect).toHaveBeenCalledWith(0);
    fireEvent.click(screen.getByRole('button', { name: 'Edit pull quote module 1' }));
    expect(state.editModule).toHaveBeenCalledWith(0);
    fireEvent.click(screen.getByRole('button', { name: 'Delete pull quote module 1' }));
    expect(state.deleteModule).toHaveBeenCalledWith(0);
  });

  it('Board: two modules of one type get different names', () => {
    const state = {
      ...editorState(),
      sections: [
        {
          title: 'Opening',
          level: 1,
          content: '# Opening\nMade-up words.\n<!-- MODULE_0 -->\n<!-- MODULE_1 -->',
        },
      ],
      moduleItems: [
        { type: 'pull_quote', align: 'left', content: 'A made-up quote.' },
        { type: 'pull_quote', align: 'left', content: 'Another made-up quote.' },
      ],
    };
    useEditor.mockReturnValue(state);
    render(<BoardTab />);

    fireEvent.click(screen.getByRole('button', { name: 'Edit pull quote module 2' }));
    expect(state.editModule).toHaveBeenCalledWith(1);
    fireEvent.click(screen.getByRole('button', { name: 'Delete pull quote module 1' }));
    expect(state.deleteModule).toHaveBeenCalledWith(0);
  });

  it('Modules: each module’s pencil and bin name the module and its place', () => {
    const state = editorState();
    useEditor.mockReturnValue(state);
    render(<ModulesTab />);

    fireEvent.click(screen.getByRole('button', { name: 'Edit pull quote module 1' }));
    expect(state.editModule).toHaveBeenCalledWith(0);
    fireEvent.click(screen.getByRole('button', { name: 'Delete pull quote module 1' }));
    expect(state.deleteModule).toHaveBeenCalledWith(0);
  });
});
