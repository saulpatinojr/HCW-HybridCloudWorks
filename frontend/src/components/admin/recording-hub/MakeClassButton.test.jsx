/**
 * "Make an audio class" (ADR 0055). What must hold: only what the owner gave
 * is sent; the job is followed and its draft linked; a recording that already
 * has a class says so and offers "Make it again" for a draft only; a refusal
 * shows the server's sentence; and a server without the route says the
 * update is needed.
 */
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';

const makeClass = vi.fn();
vi.mock('@/lib/listenAndLearn', async (importOriginal) => ({
  ...(await importOriginal()),
  makeClassFromRecording: (...args) => makeClass(...args),
}));
const getJSON = vi.fn();
vi.mock('@/lib/api', () => ({
  getJSON: (...args) => getJSON(...args),
  postJSON: vi.fn(),
  sendJSON: vi.fn(),
}));

const { default: MakeClassButton } = await import('./MakeClassButton');
const { classFormAfterPick, classRequest, EMPTY_CLASS_FORM, NOTHING_WROTE } =
  await import('./classForm');

const STORED = { storedRecordingId: 'rec-1' };
const HREF = '/admin/listen-and-learn?tab=review&platform=azure&exam=EX-100&chapter=class_1';

function openDialog(exam = 'EX-100') {
  render(<MakeClassButton label="Example recording" recording={STORED} />);
  fireEvent.click(screen.getByRole('button', { name: 'Make an audio class: Example recording' }));
  if (exam) fireEvent.change(screen.getByLabelText('Exam code'), { target: { value: exam } });
}
const send = () => fireEvent.click(screen.getByRole('button', { name: 'Make the class' }));
const refusal = (status, message, code) => Object.assign(new Error(message), { status, code });

beforeEach(() => {
  makeClass.mockReset();
  getJSON.mockReset().mockResolvedValue({ items: [] });
});

describe('MakeClassButton', () => {
  it('needs an exam code, and sends only what was given', async () => {
    makeClass.mockResolvedValue({ alreadyMade: true, areaSlug: 'class_1', status: 'draft' });
    openDialog('');
    expect(screen.getByRole('button', { name: 'Make the class' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Exam code'), { target: { value: ' EX-100 ' } });
    send();
    await screen.findByText(/already has a class/);
    expect(makeClass.mock.calls[0][0]).toEqual({
      platform: 'azure',
      examCode: 'EX-100',
      storedRecordingId: 'rec-1',
    });
  });

  it('shows the job, can be closed while it runs, and links the draft when it is done', async () => {
    let finish;
    makeClass.mockImplementation((_fields, { onAccepted, onUpdate }) => {
      onAccepted({ jobId: 'job-1' });
      onUpdate({ status: 'running' });
      return new Promise((resolve) => {
        finish = resolve;
      });
    });
    openDialog();
    send();
    expect(await screen.findByText(/Writing and reading the class/)).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: 'Close' })[0]);
    const button = await screen.findByRole('button', {
      name: 'Making the class: Example recording',
    });
    await act(async () =>
      finish({
        status: 'succeeded',
        result: { areaSlug: 'class_1', failed: 0, generated: 1, audioError: null },
      })
    );
    fireEvent.click(button);
    expect(await screen.findByText(/A draft class is ready to review/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open the class' })).toHaveAttribute('href', HREF);
  });

  it('offers "Make it again" for a draft, and drops the offer once the exam is changed', async () => {
    makeClass.mockResolvedValue({ alreadyMade: true, areaSlug: 'class_1', status: 'draft' });
    openDialog();
    send();
    const again = await screen.findByRole('button', { name: 'Make it again' });
    fireEvent.click(again);
    await waitFor(() => expect(makeClass).toHaveBeenCalledTimes(2));
    expect(makeClass.mock.calls[1][0]).toMatchObject({ examCode: 'EX-100', again: true });
    await screen.findByRole('button', { name: 'Make it again' });
    fireEvent.change(screen.getByLabelText('Exam code'), { target: { value: 'EX-200' } });
    expect(screen.queryByRole('button', { name: 'Make it again' })).not.toBeInTheDocument();
  });

  it('does not offer to replace a class that is on the site', async () => {
    makeClass.mockResolvedValue({ alreadyMade: true, areaSlug: 'class_1', status: 'published' });
    openDialog();
    send();
    expect(await screen.findByText(/Set it back to draft on Listen & Learn/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Make it again' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open the class' })).toHaveAttribute('href', HREF);
  });

  it.each([
    [
      'the server’s sentence for a live class',
      refusal(409, 'This recording already has a class, and it is on the site.', 'class_is_live'),
      /it is on the site/,
    ],
    [
      'the server’s sentence for a recording that is gone',
      refusal(404, 'That recording was not found.'),
      /was not found/,
    ],
    [
      'that the server update is needed, when the route is not there',
      refusal(404, 'cms/listen-and-learn/from-recording failed with HTTP 404. Try again.'),
      /once the server update is in/,
    ],
    [
      'that the class is still being made, when waiting ran out',
      refusal(undefined, 'Job job-1 is still running', 'JOB_WAIT_EXCEEDED'),
      /still being made/,
    ],
  ])('says %s', async (_name, error, words) => {
    makeClass.mockRejectedValue(error);
    openDialog();
    send();
    expect(await screen.findByRole('alert')).toHaveTextContent(words);
    expect(screen.getByRole('button', { name: 'Make the class' })).toBeEnabled();
  });

  it('says why a job stopped', async () => {
    makeClass.mockResolvedValue({ status: 'failed', error: 'The monthly credits ran out.' });
    openDialog();
    send();
    expect(await screen.findByRole('alert')).toHaveTextContent('The monthly credits ran out.');
  });
});

describe('the class form', () => {
  const row = { id: 'c1', title: 'Example Associate', technology: 'AWS', examCode: 'EX-300' };

  it('is filled from a certification, never over what the owner typed', () => {
    const next = classFormAfterPick(EMPTY_CLASS_FORM, NOTHING_WROTE, row);
    expect(next.form).toMatchObject({ platform: 'aws', examCode: 'EX-300' });
    expect(next.note).toBe('Filled from the certification: exam code, platform.');
    const typed = { ...EMPTY_CLASS_FORM, examCode: 'EX-9' };
    const kept = classFormAfterPick(typed, { ...NOTHING_WROTE, examCode: '' }, row);
    expect(kept.form.examCode).toBe('EX-9');
    expect(classRequest(kept.form, STORED)).not.toHaveProperty('certTitle');
  });

  it('sends the certification’s name while the code is still its own', () => {
    const { form } = classFormAfterPick(EMPTY_CLASS_FORM, NOTHING_WROTE, row);
    expect(classRequest({ ...form, title: ' A class ' }, { recordingId: 'p1' })).toEqual({
      platform: 'aws',
      examCode: 'EX-300',
      recordingId: 'p1',
      title: 'A class',
      certTitle: 'Example Associate',
    });
  });
});
