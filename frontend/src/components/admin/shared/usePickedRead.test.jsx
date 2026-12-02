/**
 * usePickedRead, the read of one record after it was picked (#1984). What
 * must hold: the answer of a pick is handed to the form once; while the read
 * is out the hook says so; a failed read becomes the form's own sentence and
 * never the error's text; only the latest pick counts, so a slow answer (or
 * a slow failure) for an earlier pick changes nothing; nothing is handed over
 * after the form has left the page; the form's handler is the one from its
 * latest draw; and the hook keeps no copy of what was read.
 */
import { describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { usePickedRead } from './usePickedRead';

/** A read whose answer the test gives later, one per call, in call order. */
function slowRead() {
  const waiting = [];
  const read = vi.fn(
    () =>
      new Promise((resolve, reject) => {
        waiting.push({ resolve, reject });
      })
  );
  return { read, waiting };
}

const ROW_A = { id: 'rec-a', title: 'Example Recording A' };
const ROW_B = { id: 'rec-b', title: 'Example Recording B' };
const problemWords = (error) => (error?.status === 404 ? 'It is gone.' : 'It could not be read.');

function setUp(read) {
  const onAnswer = vi.fn();
  const hook = renderHook((props) => usePickedRead(props), {
    initialProps: { read, onAnswer, problemWords },
  });
  return { ...hook, onAnswer };
}

describe('usePickedRead', () => {
  it('says nothing is being read, and reads nothing, before a pick', () => {
    const { read } = slowRead();
    const { result, onAnswer } = setUp(read);
    expect(result.current).toMatchObject({ reading: false, problem: '' });
    expect(read).not.toHaveBeenCalled();
    expect(onAnswer).not.toHaveBeenCalled();
  });

  it('reads the picked row once, says it is reading, then hands the answer to the form', async () => {
    const { read, waiting } = slowRead();
    const { result, onAnswer } = setUp(read);
    act(() => {
      result.current.start(ROW_A);
    });
    expect(read.mock.calls).toEqual([[ROW_A]]);
    expect(result.current.reading).toBe(true);
    expect(onAnswer).not.toHaveBeenCalled();

    await act(async () => waiting[0].resolve({ id: 'rec-a', transcript: 'Words of A.' }));
    expect(result.current).toMatchObject({ reading: false, problem: '' });
    expect(onAnswer.mock.calls).toEqual([[{ id: 'rec-a', transcript: 'Words of A.' }, ROW_A]]);
  });

  it('turns a failed read into the form’s sentence, and never shows the error’s own text', async () => {
    const { read, waiting } = slowRead();
    const { result, onAnswer } = setUp(read);
    act(() => {
      result.current.start(ROW_A);
    });
    await act(async () =>
      waiting[0].reject(Object.assign(new Error('Recording not found'), { status: 404 }))
    );
    expect(result.current).toMatchObject({ reading: false, problem: 'It is gone.' });
    expect(onAnswer).not.toHaveBeenCalled();

    // The next pick clears the sentence while it reads.
    act(() => {
      result.current.start(ROW_B);
    });
    expect(result.current).toMatchObject({ reading: true, problem: '' });
    await act(async () => waiting[1].reject(new Error('socket hang up at 10.0.0.4')));
    expect(result.current.problem).toBe('It could not be read.');
    expect(JSON.stringify(result.current)).not.toContain('socket');
  });

  it('a read that throws nothing at all still ends, with the form’s sentence', async () => {
    const read = vi.fn().mockRejectedValue(undefined);
    const { result } = setUp(read);
    await act(async () => {
      await result.current.start(ROW_A);
    });
    expect(result.current).toMatchObject({ reading: false, problem: 'It could not be read.' });
  });

  it('counts only the latest pick: a slow answer for an earlier pick is dropped', async () => {
    const { read, waiting } = slowRead();
    const { result, onAnswer } = setUp(read);
    act(() => {
      result.current.start(ROW_A);
    });
    act(() => {
      result.current.start(ROW_B);
    });
    // The second pick answers first, and fills the form.
    await act(async () => waiting[1].resolve({ id: 'rec-b', transcript: 'Words of B.' }));
    expect(onAnswer.mock.calls).toEqual([[{ id: 'rec-b', transcript: 'Words of B.' }, ROW_B]]);
    expect(result.current.reading).toBe(false);

    // The first pick's answer lands late: nothing is handed over, nothing changes.
    await act(async () => waiting[0].resolve({ id: 'rec-a', transcript: 'Words of A.' }));
    expect(onAnswer).toHaveBeenCalledTimes(1);
    expect(result.current).toMatchObject({ reading: false, problem: '' });
  });

  it('keeps reading while the latest pick is out, whatever an earlier one answers', async () => {
    const { read, waiting } = slowRead();
    const { result, onAnswer } = setUp(read);
    act(() => {
      result.current.start(ROW_A);
    });
    act(() => {
      result.current.start(ROW_B);
    });
    await act(async () => waiting[0].reject(new Error('too slow')));
    expect(result.current).toMatchObject({ reading: true, problem: '' });
    expect(onAnswer).not.toHaveBeenCalled();
  });

  it('fills once when the same row is pressed twice', async () => {
    const { read, waiting } = slowRead();
    const { result, onAnswer } = setUp(read);
    act(() => {
      result.current.start(ROW_A);
      result.current.start(ROW_A);
    });
    await act(async () => {
      waiting[0].resolve({ id: 'rec-a', transcript: 'Words of A.' });
      waiting[1].resolve({ id: 'rec-a', transcript: 'Words of A.' });
    });
    expect(onAnswer).toHaveBeenCalledTimes(1);
  });

  it('hands nothing over once the form has left the page', async () => {
    const { read, waiting } = slowRead();
    const { result, onAnswer, unmount } = setUp(read);
    act(() => {
      result.current.start(ROW_A);
    });
    unmount();
    await act(async () => waiting[0].resolve({ id: 'rec-a', transcript: 'Words of A.' }));
    expect(onAnswer).not.toHaveBeenCalled();
  });

  it('calls the form’s handler from its latest draw, so it sees the form as it is now', async () => {
    const { read, waiting } = slowRead();
    const { result, onAnswer, rerender } = setUp(read);
    act(() => {
      result.current.start(ROW_A);
    });
    // The form is drawn again while the read is out (the owner typed something).
    const later = vi.fn();
    rerender({ read, onAnswer: later, problemWords });
    await act(async () => waiting[0].resolve({ id: 'rec-a', transcript: 'Words of A.' }));
    expect(onAnswer).not.toHaveBeenCalled();
    expect(later).toHaveBeenCalledTimes(1);
  });

  it('keeps no copy of what was read: only "reading" and a sentence come back', async () => {
    const { read, waiting } = slowRead();
    const { result } = setUp(read);
    act(() => {
      result.current.start(ROW_A);
    });
    await act(async () => waiting[0].resolve({ id: 'rec-a', transcript: 'Private words.' }));
    expect(Object.keys(result.current).sort()).toEqual(['problem', 'reading', 'start']);
    expect(JSON.stringify(result.current)).not.toContain('Private words.');
  });
});
