/**
 * Download .docx and Download .pdf (DownloadButtons.jsx): each hands the
 * shown text to the maker with its kind, says when it is working, and says so
 * when the file could not be made, leaving the page as it was.
 */
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import DownloadButtons, { DOWNLOAD_FAILED } from './DownloadButtons';

const makerOf = (make) => vi.fn(async () => make);

describe('DownloadButtons', () => {
  it('makes a Word file and a PDF of the text shown, named after the title', async () => {
    const make = vi.fn(async () => {});
    render(<DownloadButtons title="Cover letter" body="# Hi" makeFile={makerOf(make)} />);
    fireEvent.click(screen.getByRole('button', { name: 'Download .docx' }));
    await waitFor(() =>
      expect(make).toHaveBeenCalledWith('docx', { title: 'Cover letter', body: '# Hi' })
    );
    fireEvent.click(screen.getByRole('button', { name: 'Download .pdf' }));
    await waitFor(() =>
      expect(make).toHaveBeenCalledWith('pdf', { title: 'Cover letter', body: '# Hi' })
    );
    expect(screen.getByRole('status').textContent).toBe('');
  });

  it('reads what the download makes with each button', () => {
    render(<DownloadButtons title="Made-up title" body="b" makeFile={makerOf(vi.fn())} />);
    for (const name of ['Download .docx', 'Download .pdf']) {
      expect(screen.getByRole('button', { name })).toHaveAccessibleDescription(
        /^Makes a Word or PDF file of the text shown, in this browser\./
      );
    }
  });

  it('names an earlier version in the file', async () => {
    const make = vi.fn(async () => {});
    render(
      <DownloadButtons title="Cover letter" body="old" version={2} makeFile={makerOf(make)} />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Download .pdf' }));
    await waitFor(() =>
      expect(make).toHaveBeenCalledWith('pdf', { title: 'Cover letter (version 2)', body: 'old' })
    );
  });

  it('holds both buttons while a file is being made', async () => {
    let finish;
    const make = vi.fn(() => new Promise((resolve) => (finish = resolve)));
    render(<DownloadButtons title="T" body="b" makeFile={makerOf(make)} />);
    fireEvent.click(screen.getByRole('button', { name: 'Download .docx' }));
    await waitFor(() => expect(make).toHaveBeenCalled());
    expect(screen.getByRole('button', { name: 'Download .docx' }).disabled).toBe(true);
    expect(screen.getByRole('button', { name: 'Download .pdf' }).disabled).toBe(true);
    finish();
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Download .pdf' }).disabled).toBe(false)
    );
  });

  it('says so when the file could not be made, or the code could not be loaded', async () => {
    const failing = vi.fn(async () => {
      throw new Error('no');
    });
    const { unmount } = render(<DownloadButtons title="T" body="b" makeFile={makerOf(failing)} />);
    fireEvent.click(screen.getByRole('button', { name: 'Download .pdf' }));
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe(DOWNLOAD_FAILED));
    unmount();

    const notLoaded = vi.fn(async () => {
      throw new Error('chunk failed');
    });
    render(<DownloadButtons title="T" body="b" makeFile={notLoaded} />);
    fireEvent.click(screen.getByRole('button', { name: 'Download .docx' }));
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe(DOWNLOAD_FAILED));
    expect(screen.getByRole('button', { name: 'Download .docx' }).disabled).toBe(false);
  });

  it('loads the real maker on first use when none is given', async () => {
    URL.createObjectURL = vi.fn(() => 'blob:local/3');
    URL.revokeObjectURL = vi.fn();
    const names = [];
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(function save() {
        names.push(this.download);
      });
    render(<DownloadButtons title="Cover letter" body="Hello **there**" />);
    fireEvent.click(screen.getByRole('button', { name: 'Download .docx' }));
    await waitFor(() => expect(names).toEqual(['Cover letter.docx']), { timeout: 10000 });
    click.mockRestore();
  });
});
