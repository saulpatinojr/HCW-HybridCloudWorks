/**
 * Style packs on Image prompts. What these pin:
 *
 * - nothing is shown while the server has no style packs;
 * - a file that is not a zip, or is too large, is never sent;
 * - a zip goes up as base64, and the server's own reason is shown when it is refused;
 * - another version is used only after Use is pressed;
 * - a pack made for a topic says which titles it is used for;
 * - the default pack offers neither Turn off nor Remove, and a pack is removed only after a
 *   second press that names the pages it is on.
 */
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';

import StylePacksPanel from './StylePacksPanel';

const getJSON = vi.fn();
const postJSON = vi.fn();
const sendJSON = vi.fn();
vi.mock('@/lib/api', () => ({
  getJSON: (...args) => getJSON(...args),
  postJSON: (...args) => postJSON(...args),
  sendJSON: (...args) => sendJSON(...args),
}));

const version = (number) => ({ version: number, objects: 3, mascot: '', samples: 1, bytes: 900 });
const PLAIN = {
  id: 'plain',
  name: 'Plain',
  active: '1.0.0',
  on: true,
  isDefault: true,
  use: 'For most posts.',
  versions: [version('1.1.0'), version('1.0.0')],
  pages: [],
};
const DOTS = {
  id: 'dots',
  name: 'Dots',
  active: '2.0.0',
  on: true,
  isDefault: false,
  use: '',
  versions: [version('2.0.0')],
  pages: ['/azure/blog'],
};
const LIST = { success: true, defaultPack: 'plain', packs: [DOTS, PLAIN], maxBytes: 1024 };

const zip = (bytes = 'PK', name = 'plain-1.1.0.zip') =>
  new File([bytes], name, { type: 'application/zip' });
const choose = (file) =>
  fireEvent.change(screen.getByLabelText('Zip of a style pack'), { target: { files: [file] } });
const row = (name) => screen.getByRole('heading', { name }).closest('li');

beforeEach(() => {
  vi.clearAllMocks();
  getJSON.mockResolvedValue(LIST);
  postJSON.mockResolvedValue(LIST);
  sendJSON.mockResolvedValue({ ...LIST, packs: [PLAIN] });
});

async function open(onChanged) {
  render(<StylePacksPanel onChanged={onChanged} />);
  await screen.findByRole('heading', { name: 'Plain' });
}

describe('StylePacksPanel', () => {
  it('shows nothing while the server has no style packs', async () => {
    getJSON.mockRejectedValue(Object.assign(new Error('Not found'), { status: 404 }));
    const { container } = render(<StylePacksPanel />);
    await waitFor(() => expect(getJSON).toHaveBeenCalledWith('cms/style-packs'));
    expect(container).toBeEmptyDOMElement();
  });

  it('says so when none is installed', async () => {
    getJSON.mockResolvedValue({ ...LIST, packs: [] });
    render(<StylePacksPanel />);
    expect(await screen.findByText(/No style packs yet/)).toBeInTheDocument();
  });

  it('names the topics a pack is used for, while it is on', async () => {
    getJSON.mockResolvedValue({
      ...LIST,
      packs: [
        { ...DOTS, topics: ['Gardens', 'Ponds'] },
        { ...PLAIN, on: false, topics: ['Roofs'] },
      ],
    });
    await open();
    expect(row('Dots')).toHaveTextContent('Used by itself when a title has: Gardens, Ponds.');
    expect(row('Plain')).not.toHaveTextContent('Used by itself');
  });

  it('sends a zip as base64, then has the sets above read again', async () => {
    const onChanged = vi.fn();
    await open(onChanged);
    choose(zip());
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
    expect(postJSON).toHaveBeenCalledWith('cms/style-packs', { dataBase64: btoa('PK') });
  });

  it('never sends a file that is not a zip, or one that is too large', async () => {
    await open();
    choose(zip('x', 'cover.png'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Choose the .zip of a style pack.');
    choose(zip('x'.repeat(1025)));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('larger than'));
    expect(postJSON).not.toHaveBeenCalled();
  });

  it('shows why the server refused a pack', async () => {
    postJSON.mockRejectedValue(new Error('pack.json: ink is not a color.'));
    await open();
    choose(zip());
    expect(await screen.findByRole('alert')).toHaveTextContent('pack.json: ink is not a color.');
  });

  it('uses another version only after Use is pressed', async () => {
    await open();
    const plain = within(row('Plain'));
    fireEvent.change(plain.getByLabelText('Version of Plain'), { target: { value: '1.0.0' } });
    expect(plain.queryByRole('button', { name: /^Use / })).toBeNull();
    fireEvent.change(plain.getByLabelText('Version of Plain'), { target: { value: '1.1.0' } });
    expect(postJSON).not.toHaveBeenCalled();
    fireEvent.click(plain.getByRole('button', { name: 'Use 1.1.0' }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith('cms/style-packs/plain', {
        action: 'use',
        version: '1.1.0',
      })
    );
  });

  it('offers neither Turn off nor Remove on the default', async () => {
    await open();
    const plain = within(row('Plain'));
    expect(plain.getByText('Default')).toBeInTheDocument();
    expect(plain.queryByRole('button', { name: 'Turn off' })).toBeNull();
    expect(plain.queryByRole('button', { name: 'Remove Plain' })).toBeNull();
    expect(within(row('Dots')).getByRole('button', { name: 'Turn off' })).toBeInTheDocument();
  });

  it('removes a pack only after a second press that names its pages', async () => {
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'Remove Dots' }));
    const dialog = within(await screen.findByRole('dialog'));
    expect(dialog.getByText(/\/azure\/blog/)).toBeInTheDocument();
    expect(sendJSON).not.toHaveBeenCalled();
    fireEvent.click(dialog.getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(sendJSON).toHaveBeenCalledWith('cms/style-packs/dots', 'DELETE'));
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Dots' })).toBeNull());
  });

  it('shows the sample pictures of the picked version', async () => {
    await open();
    getJSON.mockResolvedValue({
      pictures: [{ slot: 'hero', width: 1200, height: 630, dataBase64: 'AAAA' }],
    });
    fireEvent.click(screen.getByRole('button', { name: 'Preview Plain 1.1.0' }));
    const picture = await screen.findByAltText('Cover in Plain');
    expect(picture).toHaveAttribute('src', 'data:image/png;base64,AAAA');
    expect(getJSON).toHaveBeenLastCalledWith('cms/style-packs/plain/preview?version=1.1.0');
  });
});
