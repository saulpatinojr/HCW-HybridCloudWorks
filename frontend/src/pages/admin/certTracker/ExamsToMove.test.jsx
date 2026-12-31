/**
 * The exams still on the Dates tab (#2436): what is moved and where to, that
 * the record is opened afterwards, and that a refusal is said. Every value is
 * made up.
 */
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { runAxe } from '@/test-utils/axe';
import ExamsToMove from './ExamsToMove';

const getJSON = vi.fn();
const postJSON = vi.fn();
vi.mock('@/lib/api', () => ({
  getJSON: (...args) => getJSON(...args),
  postJSON: (...args) => postJSON(...args),
}));

const ROUTE = 'cms/cert-tracker/exams-to-move';
const ID = 'cert_tracker_00000000-0000-4000-8000-000000000001';
const exam = (over = {}) => ({
  id: 'cert_exam_1',
  name: 'Example Cloud Associate',
  date: '2027-02-11',
  startTime: '09:00',
  endTime: '11:00',
  timeZone: 'America/New_York',
  place: 'Example Test Center',
  suggestedId: ID,
  records: [{ id: ID, etag: '"e1"', name: 'Example Cloud Associate', examDate: null }],
  ...over,
});
const answers = (...lists) => {
  getJSON.mockReset();
  for (const items of lists) getJSON.mockResolvedValueOnce({ ok: true, items });
};
const onMoved = vi.fn();
const onOpen = vi.fn();
const draw = () => render(<ExamsToMove onMoved={onMoved} onOpen={onOpen} />);
const button = () =>
  screen.findByRole('button', { name: 'Move it here: Example Cloud Associate' });

beforeEach(() => {
  onMoved.mockReset();
  onOpen.mockReset();
  postJSON.mockReset().mockResolvedValue({ ok: true, item: { id: ID } });
});

describe('ExamsToMove', () => {
  it('shows each exam with its hours and place, moves it to the likely record and opens that', async () => {
    answers([exam({ hasVoucher: true })], []);
    const { container } = draw();
    const press = await button();
    expect(
      screen.getByText('2027-02-11 · 9:00 AM to 11:00 AM Eastern · Example Test Center')
    ).toBeInTheDocument();
    expect(screen.getByText(/voucher it was booked with stays/)).toBeInTheDocument();
    expect(await runAxe(container)).toHaveNoViolations();
    fireEvent.click(press);
    await waitFor(() => expect(onOpen).toHaveBeenCalledWith(ID));
    expect(postJSON).toHaveBeenCalledWith(ROUTE, {
      planId: 'cert_exam_1',
      recordId: ID,
      etag: '"e1"',
    });
    expect(onMoved).toHaveBeenCalledTimes(1);
    await waitFor(() =>
      expect(screen.queryByRole('region', { name: 'Exams still on the Dates tab' })).toBeNull()
    );
  });

  it('makes a new record when that is picked', async () => {
    answers([exam()], []);
    draw();
    const press = await button();
    fireEvent.change(screen.getByLabelText('Move it to'), { target: { value: '' } });
    fireEvent.click(press);
    await waitFor(() => expect(onOpen).toHaveBeenCalled());
    expect(postJSON).toHaveBeenCalledWith(ROUTE, { planId: 'cert_exam_1' });
  });

  it('says why when it is refused, and reads the list again', async () => {
    answers([exam()], [exam()]);
    postJSON.mockRejectedValue(new Error('That record has another exam day.'));
    draw();
    fireEvent.click(await button());
    expect(await screen.findByRole('alert')).toHaveTextContent('That record has another exam day.');
    await waitFor(() => expect(getJSON).toHaveBeenCalledTimes(2));
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('draws nothing when no exam is left', async () => {
    answers([]);
    const { container } = draw();
    await waitFor(() => expect(getJSON).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });
});
