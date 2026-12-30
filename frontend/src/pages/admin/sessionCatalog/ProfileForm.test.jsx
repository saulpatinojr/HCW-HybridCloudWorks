/**
 * The session profile's form (#2451): what each box changes, the checklist
 * and tracker editors, the PDF's buttons, and that nothing can be sent twice.
 * Placeholders throughout.
 */
import React, { useState } from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { expectEveryHintNamed } from '@/components/admin/shared/describedByChecks';
import ProfileForm from './ProfileForm';
import { PROFILE_CHECKLIST } from './catalogModel';
import { PROFILES_NOT_AVAILABLE, profileFormFromItem, profilePayload } from './profileModel';

const PROFILE = {
  yearCreated: 2026,
  sheetVersion: '1.0',
  basedOn: null,
  checklist: PROFILE_CHECKLIST.map((entry) => ({ ...entry, done: false })),
  tracker: [
    { venue: 'Example Conference', submittedOn: '2026-05-01', status: 'approved' },
    { venue: 'Example Meetup', submittedOn: '', status: 'planned' },
  ],
  sheet: { name: 'Example Sheet.pdf', bytes: 2048, addedAt: null },
};
const ITEMS = [
  { catalogId: 'example-session-a', title: 'Example Session A', status: 'primary' },
  { catalogId: 'example-session-old', title: 'Example Old', status: 'retired' },
];

/** The form with its state held, as the page holds it. `sent()` is what Save would send now. */
function draw({ profile = PROFILE, ...over } = {}) {
  const item = {
    catalogId: 'example-session-a',
    title: 'Example Session A',
    ...(profile ? { profile } : {}),
  };
  const actions = { onSubmit: vi.fn(), onCancel: vi.fn() };
  const sheetActions = { onDownload: vi.fn(), onUpload: vi.fn(), onRemove: vi.fn() };
  const opened = profileFormFromItem(item);
  const changed = vi.fn();
  function Held() {
    const [form, setForm] = useState(opened);
    const onChange = (next) => {
      changed(next);
      setForm(next);
    };
    return (
      <ProfileForm
        item={item}
        items={ITEMS}
        form={form}
        onChange={onChange}
        busy={false}
        missing={false}
        sheetActions={sheetActions}
        {...actions}
        {...over}
      />
    );
  }
  const { container } = render(<Held />);
  const sent = () => profilePayload(changed.mock.lastCall?.[0] ?? opened);
  return { ...actions, ...sheetActions, container, sent };
}
const type = (label, value) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const press = (name) => fireEvent.click(screen.getByRole('button', { name }));

describe('ProfileForm', () => {
  it('takes the year, the version and the earlier session', () => {
    const { sent } = draw();
    type('Year created', '2025');
    type('Sheet version', '2.1');
    type('Based on', 'example-session-old');
    expect(sent()).toMatchObject({
      yearCreated: '2025',
      sheetVersion: '2.1',
      basedOn: { catalogId: 'example-session-old' },
    });
    expect(screen.getByText('2025')).toHaveAttribute('data-year-colour', 'red');
  });

  it('never offers the session itself as what it is based on', () => {
    draw();
    const options = within(screen.getByLabelText('Based on')).getAllByRole('option');
    expect(options.map((option) => option.textContent)).toEqual([
      'Not based on another session',
      'Example Old (retired)',
    ]);
  });

  it('ticks, adds, removes and puts back checklist items', () => {
    const { sent } = draw();
    const [first] = PROFILE_CHECKLIST;
    fireEvent.click(screen.getByRole('checkbox', { name: first.label }));
    expect(sent().checklist[0]).toEqual({ ...first, done: true });

    type('An item of your own', 'Placeholder item');
    press('Add item');
    expect(sent().checklist.at(-1)).toMatchObject({ label: 'Placeholder item', done: false });
    expect(sent().checklist.at(-1).key).toMatch(/^own-/);
    expect(screen.getByLabelText('An item of your own')).toHaveValue('');

    expect(
      screen.queryByRole('button', { name: 'Put back the standard items' })
    ).not.toBeInTheDocument();
    press(`Remove from the checklist: ${first.label}`);
    expect(sent().checklist.some((entry) => entry.key === first.key)).toBe(false);
    press('Put back the standard items');
    expect(sent().checklist.some((entry) => entry.key === first.key)).toBe(true);
  });

  it('adds an item on Enter without saving the form', () => {
    const { sent, onSubmit } = draw();
    type('An item of your own', 'Placeholder item');
    const box = screen.getByLabelText('An item of your own');
    // fireEvent answers false when the key's own action was stopped.
    expect(fireEvent.keyDown(box, { key: 'Enter' })).toBe(false);
    expect(sent().checklist.at(-1).label).toBe('Placeholder item');
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('edits, adds, moves and removes tracker rows', () => {
    const { sent } = draw();
    press('Add a submission');
    const row = screen.getByRole('group', { name: 'Tracker row 3' });
    fireEvent.change(within(row).getByLabelText('Vendor or event'), {
      target: { value: 'Example Summit' },
    });
    fireEvent.change(within(row).getByLabelText('Approved?'), { target: { value: 'submitted' } });
    fireEvent.change(within(row).getByLabelText('Date submitted'), {
      target: { value: '2026-07-03' },
    });
    expect(sent().tracker[2]).toEqual({
      venue: 'Example Summit',
      submittedOn: '2026-07-03',
      status: 'submitted',
    });
    press('Move up: Tracker row 3');
    press('Remove: Tracker row 1');
    expect(sent().tracker.map((r) => r.venue)).toEqual(['Example Summit', 'Example Meetup']);
    expect(screen.getByRole('button', { name: 'Move up: Tracker row 1' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Move down: Tracker row 2' })).toBeDisabled();
  });

  it('asks for a date on every row that is not only planned', () => {
    draw();
    const date = (n) =>
      within(screen.getByRole('group', { name: `Tracker row ${n}` })).getByLabelText(
        'Date submitted'
      );
    expect(date(1)).toBeRequired();
    expect(date(2)).not.toBeRequired();
  });

  it('saves once, and not while a request is out', () => {
    const { onSubmit } = draw();
    press('Save profile');
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('switches off every button that sends something while a request is out', () => {
    const { onSubmit } = draw({ busy: true });
    for (const name of [
      'Working…',
      'Cancel',
      'Download sheet',
      'Replace the PDF',
      'Remove the PDF',
    ]) {
      expect(screen.getByRole('button', { name })).toBeDisabled();
    }
    fireEvent.submit(screen.getByRole('form', { name: 'Session profile' }));
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('hands over the chosen PDF, and asks before removing the stored one', async () => {
    const { onUpload, onRemove, onSubmit } = draw();
    const file = new File(['%PDF-1.7'], 'Example.pdf', { type: 'application/pdf' });
    fireEvent.change(screen.getByLabelText('Choose the sheet PDF'), { target: { files: [file] } });
    expect(onUpload).toHaveBeenCalledWith(file);

    press('Remove the PDF');
    expect(onRemove).not.toHaveBeenCalled();
    const dialog = await screen.findByRole('dialog', { name: 'Remove the sheet PDF?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove the PDF' }));
    await waitFor(() => expect(onRemove).toHaveBeenCalledTimes(1));
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('starts a new profile with the standard checklist and an upload button', () => {
    const { sent } = draw({ profile: null });
    expect(sent().checklist).toEqual(PROFILE_CHECKLIST.map((e) => ({ ...e, done: false })));
    expect(screen.getByRole('button', { name: 'Upload the PDF' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Remove the PDF' })).not.toBeInTheDocument();
  });

  it('says when the server has no profiles yet, and keeps what was typed', () => {
    draw({ missing: true });
    expect(screen.getByRole('alert')).toHaveTextContent(PROFILES_NOT_AVAILABLE);
    expect(screen.getByLabelText('Year created')).toHaveValue('2026');
  });

  it('names every hint as its box’s description', () => {
    const { container } = draw();
    expectEveryHintNamed(container, { atLeast: 3 });
  });
});
