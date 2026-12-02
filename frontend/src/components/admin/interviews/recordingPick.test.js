/**
 * The interview form's rules for a picked recording (#1984). What must hold:
 * a pick fills an empty Transcript box with the whole transcript, as stored
 * but for its line endings, which become the one kind a text box keeps;
 * a transcript the owner pasted or edited is never replaced, and the line
 * says so and how to replace it; what an earlier pick wrote is replaced by
 * the next pick; a transcript longer than an interview takes is never cut,
 * and nothing at all is written for it; the title is filled only on the form
 * that has a Title box, only when it fits, and never with the server's
 * stand-in name; a failed read becomes a plain sentence; and nothing is ever
 * filled with "undefined".
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/api', () => ({ getJSON: vi.fn() }));

const { LIMITS } = await import('./interviewLimits');
const {
  GONE_WORDS,
  NOTHING_PICKED,
  NO_TRANSCRIPT_WORDS,
  READ_FAILED_WORDS,
  REPLACE_WORDS,
  UNCHANGED_WORDS,
  formAfterPickedRecording,
  recordingReadProblem,
  tooLongWords,
  wroteStillHeld,
} = await import('./recordingPick');

const EMPTY = { transcript: '', title: '' };
const REC_A = {
  id: 'rec-a',
  title: 'Example Recording A',
  date: '2026-11-20',
  transcript: 'Speaker 1: An example question?\nSpeaker 2: An example answer.',
};
const REC_B = {
  id: 'rec-b',
  title: 'Example Recording B',
  date: '2026-11-21',
  transcript: 'Speaker 1: Another example question?',
};
const withTitle = { withTitle: true };

describe('the limits a picked recording is held to', () => {
  it('are the interview form’s own: 400,000 characters of transcript, 160 of title', () => {
    expect(LIMITS.MAX_TRANSCRIPT).toBe(400_000);
    expect(LIMITS.MAX_TITLE).toBe(160);
  });
});

describe('formAfterPickedRecording: a pick into an empty form', () => {
  it('fills the transcript, whole and as stored, and says so', () => {
    expect(formAfterPickedRecording(EMPTY, NOTHING_PICKED, REC_A)).toEqual({
      patch: { transcript: REC_A.transcript },
      wrote: { transcript: REC_A.transcript, title: '' },
      note: 'Filled from the recording: transcript.',
    });
  });

  it('fills the title too on the form that has a Title box', () => {
    expect(formAfterPickedRecording(EMPTY, NOTHING_PICKED, REC_A, withTitle)).toEqual({
      patch: { transcript: REC_A.transcript, title: 'Example Recording A' },
      wrote: { transcript: REC_A.transcript, title: 'Example Recording A' },
      note: 'Filled from the recording: transcript, title.',
    });
  });

  it('never touches the title on a form with no Title box', () => {
    const after = formAfterPickedRecording({ transcript: '' }, NOTHING_PICKED, REC_A);
    expect(Object.keys(after.patch)).toEqual(['transcript']);
    expect(after.wrote.title).toBe('');
  });

  it('keeps the spaces and the empty lines of the stored transcript', () => {
    const stored = { ...REC_A, transcript: '  Speaker 1: Hello.\n\nSpeaker 2: Hi.  \n' };
    const after = formAfterPickedRecording(EMPTY, NOTHING_PICKED, stored);
    expect(after.patch.transcript).toBe(stored.transcript);
  });

  it('takes a transcript of exactly the limit', () => {
    const atLimit = { ...REC_A, transcript: 'a'.repeat(LIMITS.MAX_TRANSCRIPT) };
    const after = formAfterPickedRecording(EMPTY, NOTHING_PICKED, atLimit);
    expect(after.patch.transcript).toHaveLength(LIMITS.MAX_TRANSCRIPT);
    expect(after.note).toBe('Filled from the recording: transcript.');
  });

  it('does not write the server’s stand-in name for a recording with no name of its own', () => {
    const unnamed = { ...REC_A, id: 'rec-9', title: 'Recording rec-9' };
    const after = formAfterPickedRecording(EMPTY, NOTHING_PICKED, unnamed, withTitle);
    expect(after.patch).toEqual({ transcript: REC_A.transcript, title: '' });
    expect(after.note).toBe('Filled from the recording: transcript.');
  });

  it('leaves out a title that is longer than an interview’s title, and does not cut it', () => {
    const longTitle = { ...REC_A, title: 'A'.repeat(LIMITS.MAX_TITLE + 1) };
    const after = formAfterPickedRecording(EMPTY, NOTHING_PICKED, longTitle, withTitle);
    expect(after.patch.title).toBe('');
    const fits = { ...REC_A, title: 'A'.repeat(LIMITS.MAX_TITLE) };
    expect(formAfterPickedRecording(EMPTY, NOTHING_PICKED, fits, withTitle).patch.title).toBe(
      fits.title
    );
  });
});

describe('formAfterPickedRecording: a pick never replaces what the owner pasted or typed', () => {
  const pasted = { transcript: 'Speaker 1: My own pasted words.', title: 'My own title' };

  it('leaves a pasted transcript and a typed title, and says how to replace the transcript', () => {
    const after = formAfterPickedRecording(pasted, NOTHING_PICKED, REC_A, withTitle);
    expect(after.patch).toEqual(pasted);
    expect(after.wrote).toEqual({ transcript: '', title: '' });
    expect(after.note).toBe(
      `Nothing was filled from the recording. Left as you had it: transcript, title. ${REPLACE_WORDS}`
    );
    expect(REPLACE_WORDS).toBe(
      'To use the recording’s transcript, clear the Transcript box and pick again.'
    );
  });

  it('fills the title and keeps the pasted transcript, when only the transcript is the owner’s', () => {
    const form = { transcript: pasted.transcript, title: '' };
    const after = formAfterPickedRecording(form, NOTHING_PICKED, REC_A, withTitle);
    expect(after.patch).toEqual({ transcript: pasted.transcript, title: 'Example Recording A' });
    expect(after.note).toBe(
      `Filled from the recording: title. Left as you had it: transcript. ${REPLACE_WORDS}`
    );
  });

  it('replaces what a first pick wrote when a second recording is picked', () => {
    const first = formAfterPickedRecording(EMPTY, NOTHING_PICKED, REC_A, withTitle);
    const second = formAfterPickedRecording(first.patch, first.wrote, REC_B, withTitle);
    expect(second.patch).toEqual({ transcript: REC_B.transcript, title: 'Example Recording B' });
    expect(second.note).toBe('Filled from the recording: transcript, title.');
  });

  it('keeps a picked transcript the owner then edited, when a second recording is picked', () => {
    const first = formAfterPickedRecording(EMPTY, NOTHING_PICKED, REC_A, withTitle);
    const edited = { ...first.patch, transcript: `${REC_A.transcript}\nSpeaker 1: One more.` };
    const wrote = wroteStillHeld(first.wrote, edited);
    const second = formAfterPickedRecording(edited, wrote, REC_B, withTitle);
    expect(second.patch.transcript).toBe(edited.transcript);
    expect(second.patch.title).toBe('Example Recording B');
    expect(second.note).toContain('Left as you had it: transcript.');
  });

  it('fills the box again once the owner has cleared it, which is how a transcript is replaced', () => {
    const cleared = { transcript: '', title: 'My own title' };
    const after = formAfterPickedRecording(cleared, NOTHING_PICKED, REC_B, withTitle);
    expect(after.patch).toEqual({ transcript: REC_B.transcript, title: 'My own title' });
    expect(after.note).toBe('Filled from the recording: transcript. Left as you had it: title.');
  });
});

describe('formAfterPickedRecording: a transcript longer than an interview takes', () => {
  const tooLong = { ...REC_A, transcript: 'a'.repeat(LIMITS.MAX_TRANSCRIPT + 1) };

  it('writes nothing, in part or in whole, and says how long it is and what the limit is', () => {
    const after = formAfterPickedRecording(EMPTY, NOTHING_PICKED, tooLong, withTitle);
    expect(after.patch).toEqual({});
    expect(after.wrote).toBe(NOTHING_PICKED);
    expect(after.note).toBe(
      'That recording’s transcript is 400,001 characters, and an interview takes 400,000 at most. Nothing was filled.'
    );
    expect(tooLongWords(512_340)).toContain('512,340 characters');
  });

  it('leaves the box as it was, whether it held the owner’s words or an earlier pick’s', () => {
    const first = formAfterPickedRecording(EMPTY, NOTHING_PICKED, REC_A, withTitle);
    const after = formAfterPickedRecording(first.patch, first.wrote, tooLong, withTitle);
    expect(after.patch).toEqual({});
    // The note of what the earlier pick wrote is kept, so a later pick can still replace it.
    expect(after.wrote).toBe(first.wrote);
    // The earlier recording's text is still in the boxes, and the line says so.
    expect(after.note).toBe(
      `That recording’s transcript is 400,001 characters, and an interview takes 400,000 at most. Nothing was filled. ${UNCHANGED_WORDS}`
    );
    expect(UNCHANGED_WORDS).toBe('The boxes are as they were.');
  });

  it('says the boxes are as they were whenever a box holds something, and not over empty boxes', () => {
    const own = { transcript: 'Speaker 1: My own pasted words.', title: '' };
    expect(formAfterPickedRecording(own, NOTHING_PICKED, tooLong, withTitle).note).toContain(
      UNCHANGED_WORDS
    );
    const titled = { transcript: '', title: 'My own title' };
    expect(formAfterPickedRecording(titled, NOTHING_PICKED, tooLong, withTitle).note).toContain(
      UNCHANGED_WORDS
    );
    // A typed title is not one of the boxes on the form that has no Title box.
    expect(formAfterPickedRecording(titled, NOTHING_PICKED, tooLong).note).not.toContain(
      UNCHANGED_WORDS
    );
    expect(formAfterPickedRecording(EMPTY, NOTHING_PICKED, tooLong, withTitle).note).not.toContain(
      UNCHANGED_WORDS
    );
    // The same for a recording that has no transcript to give.
    const blank = { ...REC_A, transcript: '   ' };
    expect(formAfterPickedRecording(own, NOTHING_PICKED, blank, withTitle).note).toBe(
      `${NO_TRANSCRIPT_WORDS} ${UNCHANGED_WORDS}`
    );
  });
});

describe('formAfterPickedRecording: an answer with no transcript in it', () => {
  it.each([
    ['empty text', { ...REC_A, transcript: '' }],
    ['only spaces', { ...REC_A, transcript: '  \n ' }],
    ['no such field', { id: 'rec-a', title: 'Example Recording A' }],
    ['something that is not text', { ...REC_A, transcript: 42 }],
    ['no recording at all', undefined],
  ])('writes nothing and says so: %s', (_, recording) => {
    const after = formAfterPickedRecording(EMPTY, NOTHING_PICKED, recording, withTitle);
    expect(after).toEqual({ patch: {}, wrote: NOTHING_PICKED, note: NO_TRANSCRIPT_WORDS });
    expect(JSON.stringify(after)).not.toContain('undefined');
  });
});

describe('recordingReadProblem, the sentence for a failed read', () => {
  it('says the recording is gone for a 404', () => {
    expect(recordingReadProblem({ status: 404, message: 'Recording not found' })).toBe(GONE_WORDS);
    expect(GONE_WORDS).toBe('That recording is no longer there.');
  });

  it('says it could not be read for anything else, and never repeats the error’s own text', () => {
    for (const error of [
      { status: 500, message: 'Failed to read recording' },
      { status: 403, message: 'Forbidden' },
      new Error('Failed to fetch'),
      new TypeError('undefined is not a function'),
      undefined,
      null,
      'a string',
    ]) {
      expect(recordingReadProblem(error)).toBe(READ_FAILED_WORDS);
    }
    expect(READ_FAILED_WORDS).not.toMatch(/undefined|fetch|Failed to read/);
  });
});

describe('wroteStillHeld, the note of what a pick wrote once the boxes change', () => {
  const wrote = { transcript: REC_A.transcript, title: 'Example Recording A' };

  it('is the same note while the boxes hold exactly what the pick wrote', () => {
    const form = { transcript: REC_A.transcript, title: 'Example Recording A' };
    expect(wroteStillHeld(wrote, form)).toBe(wrote);
    expect(wroteStillHeld(NOTHING_PICKED, { transcript: 'typed', title: 'typed' })).toBe(
      NOTHING_PICKED
    );
  });

  it('drops the note of a box the owner typed in, and keeps the other', () => {
    const form = { transcript: `${REC_A.transcript} more`, title: 'Example Recording A' };
    expect(wroteStillHeld(wrote, form)).toEqual({ transcript: '', title: 'Example Recording A' });
    expect(wroteStillHeld(wrote, { transcript: '', title: '' })).toEqual(NOTHING_PICKED);
  });

  it('so words typed back exactly as a pick wrote them are the owner’s', () => {
    const typedOver = wroteStillHeld(wrote, { transcript: 'x', title: 'Example Recording A' });
    const typedBack = { transcript: REC_A.transcript, title: 'Example Recording A' };
    const after = formAfterPickedRecording(typedBack, typedOver, REC_B, withTitle);
    expect(after.patch.transcript).toBe(REC_A.transcript);
    expect(after.patch.title).toBe('Example Recording B');
  });
});

describe('formAfterPickedRecording: a transcript stored with Windows line endings', () => {
  const windows = {
    ...REC_A,
    transcript: 'Speaker 1: Hello.\r\n\r\nSpeaker 2: Hi.\r\nSpeaker 1: An old Mac line.\rThe end.',
  };
  const asABoxKeepsIt =
    'Speaker 1: Hello.\n\nSpeaker 2: Hi.\nSpeaker 1: An old Mac line.\nThe end.';

  it('is taken into the form with the one line ending a text box keeps, and nothing else changed', () => {
    const after = formAfterPickedRecording(EMPTY, NOTHING_PICKED, windows);
    expect(after.patch.transcript).toBe(asABoxKeepsIt);
    expect(after.patch.transcript).not.toContain('\r');
    // What the pick is noted to have written is the same text, so the box "still holds it".
    expect(after.wrote.transcript).toBe(after.patch.transcript);
    expect(wroteStillHeld(after.wrote, after.patch)).toBe(after.wrote);
  });

  it('is still the pick’s own text afterwards, so the next pick replaces it', () => {
    const first = formAfterPickedRecording(EMPTY, NOTHING_PICKED, windows, withTitle);
    // The form as the box reports it back: the same text, with no carriage return to differ on.
    const shown = { ...first.patch, transcript: asABoxKeepsIt };
    const second = formAfterPickedRecording(
      shown,
      wroteStillHeld(first.wrote, shown),
      REC_B,
      withTitle
    );
    expect(second.patch.transcript).toBe(REC_B.transcript);
    expect(second.note).toBe('Filled from the recording: transcript, title.');
  });

  it('is measured against the limit as it will be sent, not as it was stored', () => {
    // 200,000 lines of one letter: 600,000 characters as stored, 400,000 as sent.
    const atLimit = { ...REC_A, transcript: 'a\r\n'.repeat(LIMITS.MAX_TRANSCRIPT / 2) };
    expect(atLimit.transcript).toHaveLength(600_000);
    const fits = formAfterPickedRecording(EMPTY, NOTHING_PICKED, atLimit);
    expect(fits.patch.transcript).toHaveLength(LIMITS.MAX_TRANSCRIPT);
    expect(fits.note).toBe('Filled from the recording: transcript.');

    const over = { ...REC_A, transcript: `${atLimit.transcript}b` };
    const refused = formAfterPickedRecording(EMPTY, NOTHING_PICKED, over);
    expect(refused.patch).toEqual({});
    // The length it gives is the length that would be sent.
    expect(refused.note).toBe(
      'That recording’s transcript is 400,001 characters, and an interview takes 400,000 at most. Nothing was filled.'
    );
  });
});
