/**
 * The import dialog's own rules, on top of the shared record picker it
 * renders. What must hold: it never sends more records than one import
 * takes, and says when that number is reached; and a record that was chosen
 * and has since been recorded is neither counted on the button nor sent.
 */
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';

const loadRecords = vi.fn();
// The real module's list and limits, with only the request replaced.
vi.mock('@/lib/api', () => ({ getJSON: vi.fn() }));
vi.mock('@/lib/recordSources', async (importOriginal) => ({
  ...(await importOriginal()),
  loadRecords: (...args) => loadRecords(...args),
}));

const { default: ImportDialog } = await import('./ImportDialog');
const { IMPORT_IDS_MAX } = await import('./ambassadorModel');

const PROGRAMS = [{ id: 'program-example', name: 'Example Program' }];

const talk = (index) => ({
  id: `event-${index}`,
  title: `Example Talk ${index}`,
  date: '2026-08-14',
  url: null,
  technology: '',
});
const answer = (rows) => ({ rows, total: rows.length, technologies: [] });

function dialogProps(over = {}) {
  return {
    sourceModule: 'speaking',
    programs: PROGRAMS,
    importedIds: [],
    onClose: vi.fn(),
    onImport: vi.fn(async () => true),
    importing: false,
    ...over,
  };
}

const dialog = () => within(screen.getByRole('dialog'));
const importButton = () => dialog().getByRole('button', { name: /^Import/ });
const box = (index) =>
  dialog().getByRole('checkbox', { name: new RegExp(`^Example Talk ${index} `) });

beforeEach(() => {
  loadRecords.mockReset().mockResolvedValue(answer([talk(1), talk(2), talk(3)]));
});

describe('ImportDialog', () => {
  it('asks the picker for the most rows one request gives', async () => {
    render(<ImportDialog {...dialogProps()} />);
    await dialog().findByRole('checkbox', { name: /^Example Talk 1 / });
    expect(loadRecords).toHaveBeenCalledWith('speaking', { q: '', technology: '', limit: 200 });
  });

  it('sends the chosen ids and the chosen programs, and closes when the import went through', async () => {
    const props = dialogProps();
    render(<ImportDialog {...props} />);
    fireEvent.click(await dialog().findByRole('checkbox', { name: /^Example Talk 2 / }));
    fireEvent.click(dialog().getByRole('checkbox', { name: 'Example Program' }));
    expect(importButton()).toHaveTextContent('Import 1 item');
    await act(async () => {
      fireEvent.click(importButton());
    });
    expect(props.onImport).toHaveBeenCalledWith(['event-2'], ['program-example']);
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it('neither counts nor sends a chosen record that has since been recorded', async () => {
    const props = dialogProps();
    const { rerender } = render(<ImportDialog {...props} />);
    fireEvent.click(await dialog().findByRole('checkbox', { name: /^Example Talk 2 / }));
    fireEvent.click(box(3));
    expect(importButton()).toHaveTextContent('Import 2 items');

    // The evidence behind the dialog is read again: talk 2 is now recorded.
    rerender(<ImportDialog {...props} importedIds={['event-2']} />);
    expect(box(2)).toBeDisabled();
    expect(box(2)).toHaveAccessibleName(/already imported/);
    expect(importButton()).toHaveTextContent('Import 1 item');
    await act(async () => {
      fireEvent.click(importButton());
    });
    expect(props.onImport).toHaveBeenCalledWith(['event-3'], []);
  });

  it('has nothing to import when everything chosen has since been recorded', async () => {
    const props = dialogProps();
    const { rerender } = render(<ImportDialog {...props} />);
    fireEvent.click(await dialog().findByRole('checkbox', { name: /^Example Talk 2 / }));
    rerender(<ImportDialog {...props} importedIds={['event-2']} />);
    expect(importButton()).toBeDisabled();
    expect(importButton()).toHaveTextContent('Import items');
    fireEvent.click(importButton());
    expect(props.onImport).not.toHaveBeenCalled();
  });

  it('stops at the most records one import takes, says so, and sends no more than that', async () => {
    // One more row than one import takes. (The route gives 200 rows at most;
    // the extra row stands for a choice made under an earlier search.)
    const rows = Array.from({ length: IMPORT_IDS_MAX + 1 }, (_, index) => talk(index));
    loadRecords.mockResolvedValue(answer(rows));
    const props = dialogProps();
    render(<ImportDialog {...props} />);
    await dialog().findByRole('checkbox', { name: /^Example Talk 0 / });

    fireEvent.click(dialog().getByRole('button', { name: 'Select all available' }));
    expect(importButton()).toHaveTextContent(`Import ${IMPORT_IDS_MAX} items`);
    expect(dialog().getByRole('status')).toHaveTextContent(
      `${IMPORT_IDS_MAX} chosen, the most at one time`
    );
    // The row past the limit cannot be added ...
    const extra = box(IMPORT_IDS_MAX);
    expect(extra).toBeDisabled();
    expect(extra).not.toBeChecked();
    // ... and a chosen one can still be taken back.
    expect(box(0)).not.toBeDisabled();

    await act(async () => {
      fireEvent.click(importButton());
    });
    const [[sent]] = props.onImport.mock.calls;
    expect(sent).toHaveLength(IMPORT_IDS_MAX);
    expect(sent).not.toContain(`event-${IMPORT_IDS_MAX}`);
  });

  it('keeps the dialog open when the import did not go through', async () => {
    const props = dialogProps({ onImport: vi.fn(async () => false) });
    render(<ImportDialog {...props} />);
    fireEvent.click(await dialog().findByRole('checkbox', { name: /^Example Talk 1 / }));
    await act(async () => {
      fireEvent.click(importButton());
    });
    expect(props.onClose).not.toHaveBeenCalled();
  });
});
