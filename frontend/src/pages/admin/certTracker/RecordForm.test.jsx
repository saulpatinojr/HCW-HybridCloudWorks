/**
 * The Cert tracker's form (#2436, T3b): copy buttons copy the field's value,
 * a new voucher with no dates gets a portal check day 14 days ahead, the
 * statuses offered follow the lifecycle, and no box is for a voucher code.
 * Every value is made up.
 */
import React, { useState } from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EXAM_SERVER_WAITS } from './ExamFields';
import RecordForm from './RecordForm';
import { emptyForm, formFromItem } from './trackerForm';

const TODAY = '2026-03-01';

function Harness({
  initial,
  storedStatus = null,
  mode = 'new',
  onSubmit = vi.fn(),
  keepsExam = true,
}) {
  const [form, setForm] = useState(initial);
  return (
    <>
      <RecordForm
        mode={mode}
        form={form}
        onChange={setForm}
        onSubmit={() => onSubmit(form)}
        onCancel={vi.fn()}
        busy={false}
        storedStatus={storedStatus}
        today={TODAY}
        keepsExam={keepsExam}
      />
      <output data-testid="form">{JSON.stringify(form)}</output>
    </>
  );
}

const current = () => JSON.parse(screen.getByTestId('form').textContent);

describe('RecordForm', () => {
  let writeText;
  beforeEach(() => {
    writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  });
  afterEach(() => {
    delete navigator.clipboard;
  });

  it('takes the exam’s hours, time zone and place, and Outlook only when ticked', () => {
    render(<Harness initial={emptyForm()} />);
    const exam = within(screen.getByRole('group', { name: /hours and place/ }));
    expect(exam.getByLabelText('Time zone')).toHaveValue('America/Chicago');
    fireEvent.change(exam.getByLabelText('Starts'), { target: { value: '09:00' } });
    fireEvent.change(exam.getByLabelText('Time zone'), { target: { value: 'America/New_York' } });
    fireEvent.change(exam.getByLabelText('Where'), { target: { value: 'Example Test Center' } });
    expect(exam.getByRole('checkbox', { name: /Outlook/ })).not.toBeChecked();
    expect(current().exam).toEqual({
      startTime: '09:00',
      endTime: '',
      timeZone: 'America/New_York',
      place: 'Example Test Center',
      onOutlook: false,
    });
  });

  it('says what waits while the server is older than the exam’s hours', () => {
    render(<Harness initial={emptyForm()} keepsExam={false} />);
    expect(screen.getByText(EXAM_SERVER_WAITS)).toBeInTheDocument();
    expect(screen.queryByLabelText('Starts')).toBeNull();
  });

  it("copies the exam code's value", async () => {
    render(
      <Harness initial={{ ...emptyForm(), name: 'Example Cloud Associate', examCode: 'EX-100' }} />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Copy Exam code' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('EX-100'));
    expect(await screen.findByText('Copied')).toBeInTheDocument();
  });

  it('gives a new voucher a portal check day 14 days ahead, and copies its folder and hint', async () => {
    render(<Harness initial={emptyForm()} />);
    fireEvent.click(screen.getByRole('button', { name: /Add voucher/ }));
    const card = screen.getByRole('group', { name: /Voucher 1/ });
    expect(within(card).getByLabelText(/Check the portal on/)).toHaveValue('2026-03-15');
    fireEvent.change(within(card).getByLabelText(/^Folder/), {
      target: { value: 'Example folder' },
    });
    fireEvent.click(within(card).getByRole('button', { name: 'Copy Folder' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('Example folder'));
    expect(current().vouchers[0].portalCheckDate).toBe('2026-03-15');
  });

  it('shows the portal boxes for a voucher kept in a vendor portal', () => {
    render(<Harness initial={emptyForm()} />);
    fireEvent.click(screen.getByRole('button', { name: /Add voucher/ }));
    const card = screen.getByRole('group', { name: /Voucher 1/ });
    fireEvent.change(within(card).getByLabelText('Where it is'), {
      target: { value: 'vendor-portal' },
    });
    expect(within(card).getByLabelText(/^Portal link/)).toBeInTheDocument();
    expect(within(card).queryByLabelText(/^Mailbox/)).toBeNull();
  });

  it('removes a voucher card', () => {
    render(<Harness initial={emptyForm()} />);
    fireEvent.click(screen.getByRole('button', { name: /Add voucher/ }));
    fireEvent.click(screen.getByRole('button', { name: /Remove voucher 1/ }));
    expect(current().vouchers).toEqual([]);
  });

  it('says beside the boxes that a code is never pasted here, and has no box for one', () => {
    render(<Harness initial={emptyForm()} />);
    fireEvent.click(screen.getByRole('button', { name: /Add voucher/ }));
    expect(screen.getAllByText(/Never the voucher code itself/).length).toBeGreaterThan(0);
    expect(screen.queryByLabelText(/^code$/i)).toBeNull();
    expect(screen.queryByLabelText(/voucher code/i)).toBeNull();
  });

  it('offers a new record its starting statuses and never Passed or Failed', () => {
    render(<Harness initial={emptyForm()} />);
    const options = within(screen.getByLabelText('Status'))
      .getAllByRole('option')
      .map((o) => o.value);
    expect(options).toEqual(['holding', 'studying', 'scheduled']);
  });

  it('offers a stored record only the moves an ordinary save may make', () => {
    const item = {
      name: 'Example',
      status: 'scheduled',
      kind: 'earn',
      vouchers: [],
      dates: { examDate: '2026-04-01' },
    };
    render(<Harness initial={formFromItem(item)} storedStatus="scheduled" mode="edit" />);
    const options = within(screen.getByLabelText('Status'))
      .getAllByRole('option')
      .map((o) => o.value);
    expect(options).toEqual(['scheduled', 'studying']);
    expect(screen.queryByLabelText('Kind')).toBeNull();
  });

  it('asks for the Certifications record only on a renewal', () => {
    render(<Harness initial={emptyForm()} />);
    expect(screen.queryByLabelText(/Certifications record id/)).toBeNull();
    fireEvent.change(screen.getByLabelText('Kind'), { target: { value: 'renewal' } });
    expect(screen.getByLabelText(/Certifications record id/)).toBeInTheDocument();
  });

  it('submits the form', () => {
    const onSubmit = vi.fn();
    render(<Harness initial={{ ...emptyForm(), name: 'Example' }} onSubmit={onSubmit} />);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ name: 'Example' }));
  });
});
