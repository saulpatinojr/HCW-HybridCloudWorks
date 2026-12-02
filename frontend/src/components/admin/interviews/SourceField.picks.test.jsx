/**
 * The interview form's "Pick a recording" button (#1984). What must hold:
 *
 *   - nothing is asked of the server until the button is pressed; the list
 *     is then asked for once, with no extra fields, and the picked recording
 *     is read once, by id, from the Recording Hub's own route;
 *   - the picker has no technology pull-down (a recording names none) and
 *     every row can be pressed, although none has a link;
 *   - while the recording is read the line says so in words, and the button
 *     cannot open the list again but keeps the focus;
 *   - a pick fills an empty Transcript box, and the Title box on the form
 *     that has one; a transcript the owner pasted or edited is never
 *     replaced, and the line says how to replace it;
 *   - a transcript longer than an interview takes is not cut: nothing is
 *     written, and the line gives its length and the limit, and says the
 *     boxes are as they were;
 *   - a transcript stored with Windows line endings is held, shown and sent
 *     as the same text;
 *   - the transcript is in the form and nowhere else: not in the address,
 *     not in storage, not in the console;
 *   - a recording that is gone, a read that fails and a list that cannot be
 *     read each say so in a plain sentence, and the box can still be typed
 *     in; nothing is ever filled with "undefined" or an error's own text;
 *   - the line describes the button and the box, so a screen reader reads it.
 *
 * The rules themselves are tested in recordingPick.test.js, the read in
 * components/admin/shared/usePickedRead.test.jsx, and the save in
 * pages/admin/InterviewNewPage.test.jsx.
 */
import React, { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { inspect } from 'node:util';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const getJSON = vi.fn();
vi.mock('@/lib/api', () => ({ getJSON: (...args) => getJSON(...args) }));

const { default: SourceField } = await import('./SourceField');
const { LIMITS } = await import('./interviewLimits');

const ROWS = [
  { id: 'rec-a', title: 'Example Recording A', date: '2026-11-20', url: null, technology: '' },
  { id: 'rec-b', title: 'Example Recording B', date: '2026-11-21', url: null, technology: '' },
];
const LIST = { success: true, rows: ROWS, total: ROWS.length, technologies: [] };
const TRANSCRIPT_A = 'Speaker 1: An example question?\nSpeaker 2: An example answer.';
const TRANSCRIPT_B = 'Speaker 1: Another example question?';
const RECORDINGS = {
  'rec-a': {
    id: 'rec-a',
    title: 'Example Recording A',
    date: '2026-11-20',
    transcript: TRANSCRIPT_A,
  },
  'rec-b': {
    id: 'rec-b',
    title: 'Example Recording B',
    date: '2026-11-21',
    transcript: TRANSCRIPT_B,
  },
};

/** The server as the two routes answer it; `one` replaces the answer for one recording. */
function answerRoutes(one = {}) {
  getJSON.mockImplementation(async (route) => {
    if (route.startsWith('cms/records/recordings')) return LIST;
    const id = decodeURIComponent(route.replace('cms/recordings/', ''));
    if (Object.hasOwn(one, id)) return one[id]();
    return { success: true, item: RECORDINGS[id] };
  });
}

/** An answer the test gives later. */
function later() {
  let settle;
  const promise = new Promise((resolve, reject) => {
    settle = { resolve, reject };
  });
  return { promise, ...settle };
}

const failure = (status, message) => Object.assign(new Error(message), { status });

const PICK = 'Pick a recording';
const pickButton = () => screen.getByRole('button', { name: PICK });
const picker = () => within(screen.getByRole('dialog', { name: PICK }));
const recordingRow = (title) => picker().findByRole('button', { name: new RegExp(`^${title}`) });
const transcriptBox = () => screen.getByRole('textbox', { name: 'Transcript' });
const titleBox = () => screen.getByRole('textbox', { name: 'Title' });
const note = () => within(transcriptBox().parentElement).getByRole('status');

/** The field in a form that keeps what it is given, as the two interview pages do. */
function Form({ start, fillsTitle = true, seen }) {
  const [form, setForm] = useState({ source: 'transcript', transcript: '', url: '', ...start });
  const onChange = (patch) => {
    seen?.push(patch);
    setForm((current) => ({ ...current, ...patch }));
  };
  return (
    <form aria-label="Example form">
      {fillsTitle && (
        <label>
          Title
          <input value={form.title || ''} onChange={(e) => onChange({ title: e.target.value })} />
        </label>
      )}
      <SourceField
        form={form}
        onChange={onChange}
        audio={null}
        onAudio={() => {}}
        fillsTitle={fillsTitle}
      />
    </form>
  );
}

async function openRecordings() {
  fireEvent.click(pickButton());
  await screen.findByRole('dialog', { name: PICK });
}

async function pick(title) {
  await openRecordings();
  fireEvent.click(await recordingRow(title));
  await waitFor(() => expect(screen.queryByRole('dialog', { name: PICK })).not.toBeInTheDocument());
}

/** Pick, and wait until the recording has been read and the line says what happened. */
async function pickAndRead(title) {
  await pick(title);
  await waitFor(() => expect(pickButton()).not.toHaveAttribute('aria-disabled'));
}

beforeEach(() => {
  getJSON.mockReset();
  answerRoutes();
});

describe('the interview form’s Pick a recording button', () => {
  it('shows its whole name, sends no form, and asks the server for nothing until it is pressed', () => {
    render(<Form />);
    expect(pickButton()).toHaveTextContent(PICK);
    expect(pickButton()).toHaveAttribute('type', 'button');
    expect(transcriptBox()).toBeVisible();
    expect(note()).toBeEmptyDOMElement();
    expect(getJSON).not.toHaveBeenCalled();
  });

  it('is offered only with the transcript choice', () => {
    render(<Form start={{ source: 'url' }} />);
    expect(screen.queryByRole('button', { name: PICK })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: 'Paste a transcript' }));
    expect(pickButton()).toBeVisible();
  });

  it('asks the shared list for recordings once, with no extra fields', async () => {
    render(<Form />);
    await openRecordings();
    await recordingRow('Example Recording A');
    expect(getJSON.mock.calls).toEqual([['cms/records/recordings?limit=50']]);
  });

  it('lists each recording by its title and day, with no technology pull-down and every row pressable', async () => {
    render(<Form />);
    await openRecordings();
    const row = await recordingRow('Example Recording A');
    expect(row).toHaveTextContent('2026-11-20');
    // No link is needed: the form takes the transcript.
    expect(row).not.toHaveAttribute('aria-disabled');
    expect(picker().getByRole('status')).toHaveTextContent('2 available');
    expect(picker().getByRole('searchbox', { name: 'Search titles' })).toBeInTheDocument();
    expect(picker().queryByRole('combobox')).not.toBeInTheDocument();
    expect(picker().queryByText(/without a link/)).not.toBeInTheDocument();
  });

  it('reads the picked recording once, by id, and fills the transcript and the title', async () => {
    const seen = [];
    render(<Form seen={seen} />);
    await pickAndRead('Example Recording A');
    expect(getJSON.mock.calls).toEqual([
      ['cms/records/recordings?limit=50'],
      ['cms/recordings/rec-a'],
    ]);
    expect(transcriptBox()).toHaveValue(TRANSCRIPT_A);
    expect(titleBox()).toHaveValue('Example Recording A');
    expect(note()).toHaveTextContent('Filled from the recording: transcript, title.');
    // The form is handed the two boxes and nothing else of the recording.
    expect(seen).toEqual([{ transcript: TRANSCRIPT_A, title: 'Example Recording A' }]);
  });

  it('fills only the transcript on a form with no Title box', async () => {
    const seen = [];
    render(<Form fillsTitle={false} seen={seen} />);
    await pickAndRead('Example Recording A');
    expect(seen).toEqual([{ transcript: TRANSCRIPT_A }]);
    expect(note()).toHaveTextContent('Filled from the recording: transcript.');
  });

  it('says it is reading, in words, and will not open the list again until the answer is in', async () => {
    const slow = later();
    answerRoutes({ 'rec-a': () => slow.promise });
    render(<Form />);
    await pick('Example Recording A');
    expect(note()).toHaveTextContent('Reading the recording’s transcript…');
    expect(note()).toHaveAttribute('role', 'status');
    expect(transcriptBox()).toHaveValue('');
    // Not switched off, so it keeps the focus the closing list gave back.
    expect(pickButton()).not.toBeDisabled();
    expect(pickButton()).toHaveAttribute('aria-disabled', 'true');
    await waitFor(() => expect(pickButton()).toHaveFocus());
    fireEvent.click(pickButton());
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await act(async () => slow.resolve({ success: true, item: RECORDINGS['rec-a'] }));
    expect(transcriptBox()).toHaveValue(TRANSCRIPT_A);
    expect(pickButton()).not.toHaveAttribute('aria-disabled');
    expect(getJSON).toHaveBeenCalledTimes(2);
  });

  it('does not replace a transcript the owner pasted, and says how to replace it', async () => {
    render(<Form />);
    fireEvent.change(transcriptBox(), { target: { value: 'Speaker 1: My own pasted words.' } });
    fireEvent.change(titleBox(), { target: { value: 'My own title' } });
    await pickAndRead('Example Recording A');
    expect(transcriptBox()).toHaveValue('Speaker 1: My own pasted words.');
    expect(titleBox()).toHaveValue('My own title');
    expect(note()).toHaveTextContent(
      'Nothing was filled from the recording. Left as you had it: transcript, title. To use the recording’s transcript, clear the Transcript box and pick again.'
    );
  });

  it('keeps a transcript pasted while the recording was still being read', async () => {
    const slow = later();
    answerRoutes({ 'rec-a': () => slow.promise });
    render(<Form />);
    await pick('Example Recording A');
    fireEvent.change(transcriptBox(), { target: { value: 'Speaker 1: Pasted meanwhile.' } });
    await act(async () => slow.resolve({ success: true, item: RECORDINGS['rec-a'] }));
    expect(transcriptBox()).toHaveValue('Speaker 1: Pasted meanwhile.');
    expect(titleBox()).toHaveValue('Example Recording A');
    expect(note()).toHaveTextContent('Left as you had it: transcript.');
  });

  it('replaces what a first pick wrote when a second recording is picked', async () => {
    render(<Form />);
    await pickAndRead('Example Recording A');
    await pickAndRead('Example Recording B');
    expect(transcriptBox()).toHaveValue(TRANSCRIPT_B);
    expect(titleBox()).toHaveValue('Example Recording B');
  });

  it('keeps a picked transcript the owner then edited, even back to the very same words', async () => {
    render(<Form />);
    await pickAndRead('Example Recording A');
    fireEvent.change(transcriptBox(), { target: { value: `${TRANSCRIPT_A} And more.` } });
    fireEvent.change(transcriptBox(), { target: { value: TRANSCRIPT_A } });
    await pickAndRead('Example Recording B');
    expect(transcriptBox()).toHaveValue(TRANSCRIPT_A);
    expect(titleBox()).toHaveValue('Example Recording B');
    expect(note()).toHaveTextContent(
      'Filled from the recording: title. Left as you had it: transcript.'
    );
  });

  it('fills the box again after the owner clears it, which is how a transcript is replaced', async () => {
    render(<Form />);
    fireEvent.change(transcriptBox(), { target: { value: 'Speaker 1: My own pasted words.' } });
    await pickAndRead('Example Recording A');
    fireEvent.change(transcriptBox(), { target: { value: '' } });
    await pickAndRead('Example Recording B');
    expect(transcriptBox()).toHaveValue(TRANSCRIPT_B);
  });

  it('still knows what a pick wrote after the owner looks at another choice and comes back', async () => {
    render(<Form />);
    await pickAndRead('Example Recording A');
    fireEvent.click(screen.getByRole('radio', { name: 'Link to a recording' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Paste a transcript' }));
    expect(note()).toHaveTextContent('Filled from the recording: transcript, title.');
    await pickAndRead('Example Recording B');
    expect(transcriptBox()).toHaveValue(TRANSCRIPT_B);
  });

  it('does not cut a transcript that is too long: it writes nothing and gives the length and the limit', async () => {
    const tooLong = 'a'.repeat(LIMITS.MAX_TRANSCRIPT + 12);
    answerRoutes({
      'rec-b': () => ({ success: true, item: { ...RECORDINGS['rec-b'], transcript: tooLong } }),
    });
    const seen = [];
    render(<Form seen={seen} />);
    await pickAndRead('Example Recording A');
    await pickAndRead('Example Recording B');
    // The box and the title are as the first pick left them.
    expect(transcriptBox()).toHaveValue(TRANSCRIPT_A);
    expect(titleBox()).toHaveValue('Example Recording A');
    expect(note().textContent).toBe(
      'That recording’s transcript is 400,012 characters, and an interview takes 400,000 at most. Nothing was filled. The boxes are as they were.'
    );
    // Nothing of the long transcript reached the form, not even its start.
    expect(seen.some((patch) => String(patch.transcript || '').startsWith('aaaa'))).toBe(false);
    // The first pick's text is still the pick's, so a later pick can replace it.
    answerRoutes();
    await pickAndRead('Example Recording B');
    expect(transcriptBox()).toHaveValue(TRANSCRIPT_B);
  });

  it('holds and shows a transcript stored with Windows line endings as the same text', async () => {
    const stored = 'Speaker 1: Hello.\r\n\r\nSpeaker 2: Hi.\r\n';
    const asABoxKeepsIt = 'Speaker 1: Hello.\n\nSpeaker 2: Hi.\n';
    answerRoutes({
      'rec-a': () => ({ success: true, item: { ...RECORDINGS['rec-a'], transcript: stored } }),
    });
    const seen = [];
    render(<Form seen={seen} />);
    await pickAndRead('Example Recording A');
    // What the form was handed is what the box shows: no carriage return in either.
    expect(seen).toEqual([{ transcript: asABoxKeepsIt, title: 'Example Recording A' }]);
    expect(transcriptBox()).toHaveValue(asABoxKeepsIt);
    // It is still the pick's own text, so the next pick replaces it.
    await pickAndRead('Example Recording B');
    expect(transcriptBox()).toHaveValue(TRANSCRIPT_B);
  });

  it('says the recording is no longer there when the read answers 404, and the box can still be typed in', async () => {
    answerRoutes({
      'rec-a': () => Promise.reject(failure(404, 'Recording not found')),
    });
    render(<Form />);
    await pickAndRead('Example Recording A');
    expect(note()).toHaveTextContent('That recording is no longer there.');
    expect(transcriptBox()).toHaveValue('');
    expect(titleBox()).toHaveValue('');
    fireEvent.change(transcriptBox(), { target: { value: 'Speaker 1: Typed by hand.' } });
    expect(transcriptBox()).toHaveValue('Speaker 1: Typed by hand.');
  });

  it.each([
    ['the server fails', failure(500, 'Failed to read recording')],
    ['the request does not get through', new TypeError('Failed to fetch')],
  ])(
    'says the recording could not be read when %s, with none of the error’s own text',
    async (_, error) => {
      answerRoutes({ 'rec-a': () => Promise.reject(error) });
      render(<Form />);
      await pickAndRead('Example Recording A');
      expect(note()).toHaveTextContent(
        'The recording could not be read. Pick it again, or paste the transcript.'
      );
      expect(note()).not.toHaveTextContent(/Failed/);
      expect(transcriptBox()).toHaveValue('');
      // A second try is one press away, and works once the server answers.
      answerRoutes();
      await pickAndRead('Example Recording A');
      expect(transcriptBox()).toHaveValue(TRANSCRIPT_A);
    }
  );

  it.each([
    ['no recording in it', { success: true }],
    [
      'a recording with no transcript',
      { success: true, item: { id: 'rec-a', title: 'Example Recording A' } },
    ],
    ['nothing at all', null],
  ])('never writes "undefined" for an answer with %s', async (_, body) => {
    answerRoutes({ 'rec-a': () => body });
    render(<Form />);
    await pickAndRead('Example Recording A');
    expect(transcriptBox()).toHaveValue('');
    expect(titleBox()).toHaveValue('');
    expect(note()).toHaveTextContent(
      'That recording has no transcript to use. Nothing was filled.'
    );
    expect(document.body).not.toHaveTextContent('undefined');
  });

  it('says the list could not be read (an older server answers 404), and the box is still there to paste into', async () => {
    getJSON.mockRejectedValue(failure(404, 'cms/records/recordings failed with HTTP 404.'));
    render(<Form />);
    await openRecordings();
    expect(await picker().findByRole('alert')).toHaveTextContent('Could not read the list');
    fireEvent.click(picker().getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(transcriptBox()).toHaveValue('');
    fireEvent.change(transcriptBox(), { target: { value: 'Speaker 1: Pasted by hand.' } });
    expect(transcriptBox()).toHaveValue('Speaker 1: Pasted by hand.');
    expect(note()).toBeEmptyDOMElement();
  });

  it('describes the button and the box by the line, so a screen reader reads what the pick did', async () => {
    render(<Form />);
    expect(pickButton()).toHaveAttribute('aria-describedby', note().id);
    expect(transcriptBox().getAttribute('aria-describedby').split(' ')).toContain(note().id);
    await pickAndRead('Example Recording A');
    expect(pickButton()).toHaveAccessibleDescription(
      'Filled from the recording: transcript, title.'
    );
    expect(pickButton()).toHaveAccessibleName(PICK);
    await waitFor(() => expect(pickButton()).toHaveFocus());
    // The box keeps its own name, and its hint is still part of its description.
    expect(transcriptBox()).toHaveAccessibleDescription(/Lines that start with a speaker/);
  });

  it('does not send the form when the button, a row or Enter in the search box is pressed', async () => {
    const onSubmit = vi.fn((event) => event.preventDefault());
    render(
      <div onSubmit={onSubmit}>
        <Form />
      </div>
    );
    await openRecordings();
    const search = picker().getByRole('searchbox');
    expect(search.form).toBeNull();
    fireEvent.keyDown(search, { key: 'Enter', code: 'Enter' });
    fireEvent.click(await recordingRow('Example Recording A'));
    await waitFor(() => expect(transcriptBox()).toHaveValue(TRANSCRIPT_A));
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('keeps the transcript in the form and nowhere else: not in the address, not in storage, not in the console', async () => {
    const before = window.location.href;
    const consoles = ['log', 'error', 'warn'].map((name) =>
      vi.spyOn(console, name).mockImplementation(() => {})
    );
    try {
      render(<Form />);
      await pickAndRead('Example Recording A');
      expect(transcriptBox()).toHaveValue(TRANSCRIPT_A);
      // And a read that fails, which is where an error is most likely to be printed.
      answerRoutes({ 'rec-b': () => Promise.reject(failure(500, TRANSCRIPT_B)) });
      await pickAndRead('Example Recording B');
      expect(window.location.href).toBe(before);
      expect(window.localStorage.length).toBe(0);
      expect(window.sessionStorage.length).toBe(0);
      // Every request named the recording by its id only.
      for (const [route] of getJSON.mock.calls) expect(route).not.toContain('Speaker');
      // Nothing printed to the console holds any part of a transcript.
      for (const spy of consoles) {
        // Everything printed, written out in full: text inside an object or an error too.
        const printed = inspect(spy.mock.calls, { depth: null, maxStringLength: null });
        expect(printed).not.toContain('An example question');
        expect(printed).not.toContain('An example answer');
        expect(printed).not.toContain('Another example question');
      }
    } finally {
      for (const spy of consoles) spy.mockRestore();
    }
  });
});
