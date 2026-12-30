/**
 * Your writing guidelines on Voice & profile. What these pin:
 *
 * - a server from before them says so, and the rest of the tab is not held up;
 * - each file is saved, uploaded and taken back by itself, from the version the page read;
 * - a file that is not Markdown is never sent, and the server's own reason is shown;
 * - the download is the text, under the file's own name;
 * - the page says which writing tools read the files, and why the others do not.
 */
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';

import WritingGuidelinesCard from './WritingGuidelinesCard';

const getJSON = vi.fn();
const postJSON = vi.fn();
const downloadText = vi.fn();
vi.mock('@/lib/api', () => ({
  getJSON: (...args) => getJSON(...args),
  postJSON: (...args) => postJSON(...args),
}));
vi.mock('@/lib/downloadText', () => ({ downloadText: (...args) => downloadText(...args) }));

const version = (number, label = '') => ({
  version: number,
  label,
  savedAt: '2026-12-30T12:00:00.000Z',
});
const VOICE = {
  id: 'voice',
  name: 'voice.md',
  purpose: 'How you sound.',
  etag: '"e2"',
  active: 2,
  text: '# Voice\n',
  versions: [version(2, '1.1'), version(1, '1.0')],
};
const TONE = {
  id: 'tone',
  name: 'tone.md',
  purpose: 'How you adapt.',
  etag: null,
  active: 0,
  text: '',
  versions: [],
};
const PAGE = {
  success: true,
  files: [VOICE, TONE],
  readers: [
    { id: 'forgeDrafting', label: 'Forge drafting', reads: true, why: '' },
    { id: 'telegram', label: 'Telegram assistant', reads: false, why: 'Nothing is published.' },
  ],
  maxChars: 100,
};
const row = (name) => screen.getByRole('heading', { name }).closest('li');
const press = (name) => fireEvent.click(screen.getByRole('button', { name }));

beforeEach(() => {
  vi.clearAllMocks();
  getJSON.mockResolvedValue(PAGE);
  postJSON.mockResolvedValue(PAGE);
});

async function open() {
  render(<WritingGuidelinesCard />);
  await screen.findByRole('heading', { name: 'voice.md' });
}

describe('WritingGuidelinesCard', () => {
  it('says that it needs the next server deploy on a server from before it', async () => {
    getJSON.mockRejectedValue(Object.assign(new Error('Not found'), { status: 404 }));
    render(<WritingGuidelinesCard />);
    expect(await screen.findByText(/after the next server deploy/)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows the version in use, and that a file is not in use', async () => {
    await open();
    expect(within(row('voice.md')).getByText('Version 2 in use')).toBeInTheDocument();
    expect(within(row('tone.md')).getByText('Not in use')).toBeInTheDocument();
  });

  it('saves an edit from the version it read, and closes only once it has landed', async () => {
    await open();
    press('Read or edit voice.md');
    const box = screen.getByLabelText('Text of voice.md');
    expect(box).toHaveValue('# Voice\n');
    expect(screen.getByRole('button', { name: 'Save as a new version' })).toBeDisabled();
    fireEvent.change(box, { target: { value: '# Voice\n\nPlain.' } });

    postJSON.mockRejectedValueOnce(new Error('voice.md was changed in another tab.'));
    press('Save as a new version');
    expect(await screen.findByRole('alert')).toHaveTextContent('changed in another tab');
    expect(screen.getByLabelText('Text of voice.md')).toHaveValue('# Voice\n\nPlain.');

    press('Save as a new version');
    await waitFor(() => expect(screen.queryByLabelText('Text of voice.md')).toBeNull());
    expect(postJSON).toHaveBeenLastCalledWith('cms/writing-guidelines/voice', {
      action: 'save',
      text: '# Voice\n\nPlain.',
      basedOn: '"e2"',
    });
  });

  it('keeps the words in an open box when the file changes elsewhere, and saves over the version it was opened on', async () => {
    await open();
    press('Read or edit voice.md');
    fireEvent.change(screen.getByLabelText('Text of voice.md'), { target: { value: '# Mine' } });
    const elsewhere = { ...VOICE, etag: '"e3"', active: 3, text: '# Theirs\n' };
    elsewhere.versions = [version(3), ...VOICE.versions];
    postJSON.mockResolvedValue({ ...PAGE, files: [elsewhere, TONE] });
    const tone = new File(['# Tone'], 'tone.md');
    tone.text = async () => '# Tone';
    fireEvent.change(screen.getByLabelText('New tone.md'), { target: { files: [tone] } });
    expect(await screen.findByText('Version 3 in use')).toBeInTheDocument();
    expect(screen.getByLabelText('Text of voice.md')).toHaveValue('# Mine');
    press('Save as a new version');
    await waitFor(() =>
      expect(postJSON).toHaveBeenLastCalledWith(
        'cms/writing-guidelines/voice',
        expect.objectContaining({ text: '# Mine', basedOn: '"e2"' })
      )
    );
  });

  it('starts the list on the version in use, also after an upload', async () => {
    getJSON.mockResolvedValue({ ...PAGE, files: [{ ...VOICE, active: 1 }] });
    await open();
    expect(screen.getByLabelText('Version of voice.md')).toHaveValue('1');
    const next = { ...VOICE, active: 3, versions: [version(3), ...VOICE.versions] };
    postJSON.mockResolvedValue({ ...PAGE, files: [next] });
    const file = new File(['# V'], 'voice.md');
    file.text = async () => '# V';
    fireEvent.change(screen.getByLabelText('New voice.md'), { target: { files: [file] } });
    await waitFor(() => expect(screen.getByLabelText('Version of voice.md')).toHaveValue('3'));
  });

  it('says why a version could not be downloaded, and saves no file', async () => {
    await open();
    fireEvent.change(screen.getByLabelText('Version of voice.md'), { target: { value: '1' } });
    getJSON.mockRejectedValue(new Error('That version is not here any more.'));
    press('Download voice.md version 1');
    expect(await screen.findByRole('alert')).toHaveTextContent('not here any more');
    expect(downloadText).not.toHaveBeenCalled();
  });

  it('uploads a Markdown file, and never sends another kind or one that is too large', async () => {
    await open();
    const choose = (file) =>
      fireEvent.change(screen.getByLabelText('New tone.md'), { target: { files: [file] } });
    choose(new File(['x'], 'tone.docx'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Choose a Markdown file');
    choose(new File(['x'.repeat(401)], 'tone.md'));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('larger than 100'));
    expect(postJSON).not.toHaveBeenCalled();

    const good = new File(['# Tone'], 'tone.md');
    good.text = async () => '# Tone';
    choose(good);
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith('cms/writing-guidelines/tone', {
        action: 'save',
        text: '# Tone',
        basedOn: null,
      })
    );
  });

  it('downloads the text in use or an earlier one, and goes back to it', async () => {
    await open();
    press('Download voice.md version 2');
    await waitFor(() =>
      expect(downloadText).toHaveBeenCalledWith('# Voice\n', 'voice.md', 'text/markdown')
    );
    fireEvent.change(screen.getByLabelText('Version of voice.md'), { target: { value: '1' } });
    getJSON.mockResolvedValue({ text: '# Older\n' });
    press('Download voice.md version 1');
    await waitFor(() =>
      expect(downloadText).toHaveBeenLastCalledWith('# Older\n', 'voice.md', 'text/markdown')
    );
    expect(getJSON).toHaveBeenLastCalledWith('cms/writing-guidelines/voice?version=1');
    press('Use version 1');
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith(
        'cms/writing-guidelines/voice',
        expect.objectContaining({ action: 'use', version: 1 })
      )
    );
  });

  it('says which tools read the files and why the others do not', async () => {
    await open();
    expect(screen.getByText('Forge drafting')).toBeInTheDocument();
    expect(screen.getByText('Telegram assistant. Nothing is published.')).toBeInTheDocument();
  });
});
