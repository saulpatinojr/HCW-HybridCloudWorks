/**
 * The Prompt Library with the server's answers mocked at `getJSON`, the one
 * place every part reads through. The page must never write, so nothing else
 * of the API may be called.
 */
import React from 'react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const { getJSON, postJSON, sendJSON, copyText } = vi.hoisted(() => ({
  getJSON: vi.fn(),
  postJSON: vi.fn(),
  sendJSON: vi.fn(),
  copyText: vi.fn(),
}));
vi.mock('@/lib/api', () => ({ getJSON, postJSON, sendJSON }));
vi.mock('@/lib/clipboard', () => ({ copyText }));

import PromptLibraryPage from './PromptLibraryPage';

const ANSWERS = {
  'cms/image-prompts': {
    sets: [
      { id: 'Clouds', name: 'Clouds', purpose: 'Azure covers', primaryPrompt: 'A tidy cloud.' },
      { id: 'No words', name: 'No words' },
    ],
    prompts: [{ id: 'Hero', name: 'Hero', setName: 'Clouds' }],
    pages: [],
    legacyPages: [],
    legacySets: [],
    images: [],
    allowedPages: [],
  },
  'cms/style-packs': {
    packs: [
      {
        id: 'plain',
        name: 'Plain',
        use: 'Flat drawings.',
        active: '1.0.0',
        on: true,
        isDefault: true,
      },
      { id: 'other', name: 'Other', active: '2.1.0', on: false, isDefault: false },
    ],
    maxBytes: 1,
  },
  getForgeConfig: { prompts: { masterPrompt: 'Write plainly.', version: 4, styleRules: {} } },
  'cms/ai-routing': {
    catalogue: {
      altText: { label: 'Image alt text', description: 'Writes alt text.', route: 'Inspector' },
    },
  },
};

const answer = (changes = {}) =>
  getJSON.mockImplementation((route) => {
    const value = { ...ANSWERS, ...changes }[route];
    return value instanceof Error ? Promise.reject(value) : Promise.resolve(value);
  });

const open = () =>
  render(
    <MemoryRouter initialEntries={['/admin/prompt-library']}>
      <PromptLibraryPage />
    </MemoryRouter>
  );

const promptOf = (name) => screen.getByRole('region', { name }).textContent;

beforeEach(() => {
  vi.clearAllMocks();
  copyText.mockResolvedValue(true);
  answer();
});

describe('the Prompt Library', () => {
  it('shows all four kinds of prompt, and only reads', async () => {
    open();
    expect(screen.getByRole('heading', { level: 1, name: 'Prompt library' })).toBeInTheDocument();
    expect(await screen.findByText('Image alt text')).toBeInTheDocument();
    expect(promptOf('Prompt of Clouds')).toBe('A tidy cloud.');
    expect(screen.getByText('Plain')).toBeInTheDocument();
    expect(promptOf('Writing prompt')).toBe('Write plainly.');
    expect(screen.getByText('Version 4')).toBeInTheDocument();
    expect(promptOf('Architecture design prompt')).toMatch(/Azure Expert Designer pack/);
    expect(postJSON).not.toHaveBeenCalled();
    expect(sendJSON).not.toHaveBeenCalled();
  });

  it('links each prompt to the page it is changed on', async () => {
    open();
    expect(await screen.findByRole('link', { name: 'Clouds' })).toHaveAttribute(
      'href',
      '/admin/image-prompts?set=Clouds'
    );
    expect(screen.getByRole('link', { name: 'Change it in Forge Studio' })).toHaveAttribute(
      'href',
      '/admin/forge-studio?tab=voice'
    );
    expect(screen.getByRole('link', { name: /AI engine/ })).toHaveAttribute(
      'href',
      '/admin/ai-engine?tab=routing'
    );
  });

  it('fills a diagram prompt in from a design, with the pack of its cloud', async () => {
    open();
    const [card] = screen.getAllByRole('listitem');
    const design = within(card).getByLabelText('Fill it in from a design');
    await within(card).findByRole('option', { name: 'Serverless API' });
    fireEvent.change(design, { target: { value: 'aws/serverless-api' } });
    const prompt = promptOf('Architecture design prompt');
    expect(prompt).toMatch(/AWS Expert Designer pack/);
    expect(prompt).toMatch(/Title:\nServerless API/);

    fireEvent.click(screen.getByRole('button', { name: 'Copy the Architecture design prompt' }));
    await waitFor(() => expect(copyText).toHaveBeenCalledWith(prompt));
    expect(await within(card).findByText('Copied')).toBeInTheDocument();

    // Other words than the ones copied: the button asks for a new press.
    fireEvent.change(within(card).getByLabelText('What to draw from'), {
      target: { value: 'Two boxes and a line.' },
    });
    expect(within(card).queryByText('Copied')).toBeNull();
    expect(promptOf('Architecture design prompt')).toMatch(/Two boxes and a line\.$/);
  });

  it('says so when the browser refuses to copy', async () => {
    copyText.mockResolvedValue(false);
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Copy the Article chart prompt' }));
    expect(await screen.findByText('Select it and copy by hand')).toBeInTheDocument();
  });

  it('searches every part at once', async () => {
    open();
    await screen.findByText('Image alt text');
    const search = screen.getByLabelText('Search the prompts');
    fireEvent.change(search, { target: { value: 'azure covers' } });
    expect(screen.getByText('Clouds')).toBeInTheDocument();
    expect(screen.queryByText('No words')).toBeNull();
    expect(screen.queryByText('Image alt text')).toBeNull();
    expect(screen.queryByText('Article chart')).toBeNull();
    fireEvent.change(search, { target: { value: 'zeppelin' } });
    expect(screen.getByText('No prompt matches')).toBeInTheDocument();
  });

  it('keeps the other parts when one cannot be read', async () => {
    answer({ 'cms/image-prompts': new Error('The server is busy.') });
    open();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The image sets could not be read. The server is busy.'
    );
    expect(await screen.findByText('Image alt text')).toBeInTheDocument();
    expect(promptOf('Writing prompt')).toBe('Write plainly.');
  });

  it('has a plain line where a server has no style packs yet', async () => {
    const missing = Object.assign(new Error('Not found'), { status: 404 });
    answer({ 'cms/style-packs': missing });
    open();
    expect(await screen.findByText('No style pack is installed.')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
