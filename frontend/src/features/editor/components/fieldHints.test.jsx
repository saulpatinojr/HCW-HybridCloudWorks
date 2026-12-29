/**
 * The full editor's boxes name the lines that explain them
 * (`aria-describedby`), so a screen reader reads each line with its box.
 */
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

import { expectEveryHintNamed } from '@/components/admin/shared/describedByChecks';
import { MetadataTab } from './MetadataTab';
import { ModuleTypeInputs } from './ModuleTypeInputs';
import { useEditor } from '../context/EditorContext';

vi.mock('../context/EditorContext', () => ({ useEditor: vi.fn() }));
// The image tools and the version list read the server; this file is about
// the boxes beside them.
vi.mock('@/components/admin/ImageOrderManager', () => ({ ImageOrderManager: () => null }));
vi.mock('@/components/admin/ImageGalleryPicker', () => ({ ImageGalleryPicker: () => null }));
vi.mock('./VersionHistoryDialog', () => ({ default: () => null }));

const noop = () => {};
const editorState = {
  fields: {
    title: 'Made-up title',
    summary: '',
    tags: '',
    authorName: '',
    publishedDate: '',
    sidebarContent: '',
    draft: 'Made-up words.',
  },
  setField: noop,
  blog: { id: 'made-up' },
  coverUrl: '',
  currentTarget: '',
  destinationUrl: '',
  generateTitle: noop,
  generateSummary: noop,
  generatingTitle: false,
  generatingSummary: false,
  imageCandidates: [],
  orderedImages: [],
  updateOrderedImages: noop,
  removeOrderedImage: noop,
  attachOrderedImage: noop,
};

const form = (type) => ({ type, content: '', imageUrl: '', videoUrl: '', caption: '' });
const drawInputs = (type) =>
  render(<ModuleTypeInputs form={form(type)} setModuleFormField={noop} imageCandidates={[]} />);

describe('the Metadata tab and its hints', () => {
  it('reads "Comma-separated" with the Tags box, and names nothing on the Title box', () => {
    useEditor.mockReturnValue(editorState);
    const { container } = render(<MetadataTab />);
    expect(screen.getByLabelText('Tags')).toHaveAccessibleDescription('Comma-separated');
    expect(screen.getByLabelText('Summary')).toHaveAccessibleDescription(
      'Used in article previews and cards'
    );
    expect(screen.getByLabelText('Published date')).toHaveAccessibleDescription(/^No date yet/);
    expect(screen.getByLabelText('Title')).not.toHaveAttribute('aria-describedby');
    expectEveryHintNamed(container, { atLeast: 3 });
  });

  it('reads the sidebar line with its box once the section is open', () => {
    useEditor.mockReturnValue(editorState);
    render(<MetadataTab />);
    fireEvent.click(screen.getByRole('button', { name: 'Sidebar content' }));
    return screen.findByLabelText('Sidebar content').then((box) => {
      expect(box).toHaveAccessibleDescription(
        'Optional markdown displayed in the article sidebar.'
      );
    });
  });
});

describe('a module form and its hints', () => {
  it('reads the format line with the content box', () => {
    const { container } = drawInputs('links');
    expect(screen.getByLabelText('Links, one per line')).toHaveAccessibleDescription(
      'One link per line. Markdown format: - [Title](url)'
    );
    expectEveryHintNamed(container);
  });

  it('reads where an outside picture stays with the Image URL box', () => {
    drawInputs('picture');
    expect(screen.getByLabelText('Image URL')).toHaveAccessibleDescription(
      /^External image URLs stay external\./
    );
    // The caption box has no line of its own.
    expect(screen.getByLabelText('Caption')).not.toHaveAttribute('aria-describedby');
  });

  it('reads what a video does with the Video URL box', () => {
    drawInputs('video');
    expect(screen.getByLabelText('Video URL')).toHaveAccessibleDescription(/^YouTube only\./);
  });

  it('names nothing on a box that has no line', () => {
    drawInputs('code');
    expect(screen.getByLabelText('Code snippet')).not.toHaveAttribute('aria-describedby');
  });
});
